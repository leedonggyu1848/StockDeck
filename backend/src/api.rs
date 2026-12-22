use axum::{
    Json, Router,
    extract::{DefaultBodyLimit, MatchedPath, Path, Query, Request, State},
    http::{StatusCode, header},
    middleware::{self, Next},
    response::{IntoResponse, Response},
    routing::{get, post},
};
use serde::{Deserialize, Serialize};
use std::time::Instant;
use tower_http::{compression::CompressionLayer, services::ServeDir};
use tracing::info;

use crate::{
    analysis::{backtest, patterns},
    dart::{Cached, Dart, Profile, filings::Filing, financials::Annual, quarters::Quarter},
    db::Db,
    error::Result,
    market::{self, Bounds, Market},
    toss::Toss,
};

#[derive(Clone)]
pub struct App {
    pub chat: crate::chat::Chat,
    pub cache: std::sync::Arc<crate::analysis::Cache>,
    pub db: Db,
    pub market: Market,
    pub dart: Dart,
    pub toss: Toss,
}

pub fn router(app: App) -> Router {
    let api = Router::new()
        .route("/status", get(status))
        .route("/market", get(catalog))
        .route("/benchmarks", get(benchmarks))
        .route("/backtest", post(simulate))
        .route("/backtest/verify", post(verify_selection))
        .route("/patterns", post(search))
        .route("/sync", post(refresh))
        .route("/sync/stop", post(stop))
        .route("/stocks/{code}/candles", get(candles))
        .route("/stocks/{code}/capital-ranks", get(capital_ranks))
        .route("/stocks/{code}/company", get(company))
        .route("/stocks/{code}/filings", get(filings))
        .route("/stocks/{code}/financials", get(financials))
        .route("/stocks/{code}/quarters", get(quarters))
        .merge(crate::toss::routes())
        .merge(crate::chat::routes(app.chat.clone()))
        .layer(DefaultBodyLimit::max(65536))
        .layer(middleware::from_fn(log_api));
    Router::new()
        .nest("/api/v1", api)
        .fallback_service(ServeDir::new("dist"))
        .layer(CompressionLayer::new())
        .with_state(app)
}

async fn log_api(req: Request, next: Next) -> Response {
    let start = Instant::now();
    let route = req
        .extensions()
        .get::<MatchedPath>()
        .map(|p| p.as_str().to_owned())
        .unwrap_or_default();
    let method = req.method().clone();
    if req
        .headers()
        .get("sec-fetch-site")
        .is_some_and(|v| v == "cross-site")
    {
        return StatusCode::FORBIDDEN.into_response();
    }
    let mut res = next.run(req).await;
    res.headers_mut().insert(
        header::CACHE_CONTROL,
        header::HeaderValue::from_static("no-store"),
    );
    info!(%method,route,status=res.status().as_u16(),elapsed_ms=start.elapsed().as_millis(),"http");
    res
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Status {
    #[serde(flatten)]
    snapshot: market::Snapshot,
    sync: market::Progress,
    dart_configured: bool,
    toss_configured: bool,
}

async fn status(State(app): State<App>) -> Result<Json<Status>> {
    let sync = app.market.progress();
    let snapshot = app.db.run(market::snapshot).await?;
    Ok(Json(Status {
        snapshot,
        sync,
        dart_configured: app.dart.configured(),
        toss_configured: app.toss.configured(),
    }))
}

#[derive(Serialize)]
struct Catalog {
    status: Status,
    listings: Vec<market::Listing>,
    archive: Vec<market::Listing>,
}

async fn catalog(state: State<App>) -> Result<Json<Catalog>> {
    let Json(status) = status(state.clone()).await?;
    let latest = status.snapshot.latest;
    let cache = state.cache.clone();
    let rows = state
        .db
        .run(move |db| {
            let version = crate::analysis::revision(db, false)?;
            let mut slot = cache.catalog.lock().unwrap();
            if let Some((v, day, rows)) = &*slot
                && *v == version
                && *day == latest
            {
                return Ok(rows.clone());
            }
            let rows = market::catalog(db, latest)?;
            *slot = Some((version, latest, rows.clone()));
            Ok(rows)
        })
        .await?;
    let (listings, archive) = rows.into_iter().partition(|row| Some(row.time) == latest);
    Ok(Json(Catalog {
        status,
        listings,
        archive,
    }))
}

async fn benchmarks(
    State(app): State<App>,
    Query(bounds): Query<Bounds>,
) -> Result<Json<crate::benchmarks::Benchmarks>> {
    app.db
        .run(move |db| crate::benchmarks::calculate(db, bounds))
        .await
        .map(Json)
}

async fn search(
    State(app): State<App>,
    Json(request): Json<patterns::Request>,
) -> Result<Json<Vec<patterns::Match>>> {
    // 대량 조회가 겹쳐도 DB 읽기와 일반 API 처리가 밀리지 않게 한다.
    static SEARCH: tokio::sync::Semaphore = tokio::sync::Semaphore::const_new(1);
    let permit = SEARCH
        .acquire()
        .await
        .map_err(|_| crate::error::Error::Internal)?;
    let (stop, _alive) = tokio::sync::oneshot::channel::<()>();
    app.db
        .run(move |db| {
            let _permit = permit;
            patterns::run(db, request, &app.cache, &|| stop.is_closed())
        })
        .await
        .map(Json)
}

async fn verify_selection(
    State(app): State<App>,
    Json(selection): Json<crate::analysis::Selection>,
) -> Result<StatusCode> {
    app.db
        .run(move |db| selection.load(db, &app.cache).map(|_| ()))
        .await?;
    Ok(StatusCode::NO_CONTENT)
}

async fn simulate(
    State(app): State<App>,
    Json(request): Json<backtest::Request>,
) -> Result<Json<backtest::Report>> {
    static TESTS: tokio::sync::Semaphore = tokio::sync::Semaphore::const_new(2);
    let permit = TESTS
        .acquire()
        .await
        .map_err(|_| crate::error::Error::Internal)?;
    let (stop, _alive) = tokio::sync::oneshot::channel::<()>();
    app.db
        .run(move |db| {
            let _permit = permit;
            backtest::run(db, request, &app.cache, &|| stop.is_closed())
        })
        .await
        .map(Json)
}

#[derive(Deserialize)]
struct SyncOptions {
    days: Option<u32>,
}

async fn stop(State(app): State<App>) -> StatusCode {
    app.market.stop();
    StatusCode::ACCEPTED
}

async fn refresh(State(app): State<App>, Query(options): Query<SyncOptions>) -> Result<StatusCode> {
    app.market.refresh(options.days)?;
    Ok(StatusCode::ACCEPTED)
}

#[derive(Deserialize)]
struct RankQuery {
    oldest: Option<i64>,
    latest: Option<i64>,
}

async fn capital_ranks(
    State(app): State<App>,
    Path(code): Path<String>,
    Query(query): Query<RankQuery>,
) -> Result<Json<Vec<(i64, i64)>>> {
    let bounds = match (query.oldest, query.latest) {
        (Some(oldest), Some(latest)) => Bounds { oldest, latest },
        (None, None) => Bounds {
            oldest: 0,
            latest: i64::MAX,
        },
        _ => return Err(crate::error::Error::BadRequest),
    };
    app.db
        .run(move |db| market::capital_ranks(db, &code, bounds))
        .await
        .map(Json)
}

async fn candles(
    State(app): State<App>,
    Path(code): Path<String>,
    Query(bounds): Query<Bounds>,
) -> Result<Json<Vec<market::Candle>>> {
    let rows = app
        .db
        .run(move |db| market::candles(db, &code, bounds))
        .await?;
    Ok(Json(rows))
}

async fn company(
    State(app): State<App>,
    Path(code): Path<String>,
) -> Result<Json<Cached<Profile>>> {
    app.dart.company(&code).await.map(Json)
}

#[derive(Deserialize)]
struct FilingQuery {
    year: Option<i32>,
}

async fn filings(
    State(app): State<App>,
    Path(code): Path<String>,
    Query(query): Query<FilingQuery>,
) -> Result<Json<Cached<Vec<Filing>>>> {
    app.dart.filings(&code, query.year).await.map(Json)
}

async fn quarters(
    State(app): State<App>,
    Path(code): Path<String>,
) -> Result<Json<Cached<Vec<Quarter>>>> {
    app.dart.quarters(&code).await.map(Json)
}

async fn financials(
    State(app): State<App>,
    Path(code): Path<String>,
) -> Result<Json<Cached<Vec<Annual>>>> {
    app.dart.financials(&code).await.map(Json)
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::{
        body::{Body, to_bytes},
        http::Request,
    };
    use tower::ServiceExt;

    #[tokio::test]
    async fn serves_cached_mode_and_does_not_echo_chat() {
        let db = tokio::task::spawn_blocking(Db::test).await.unwrap();
        let http = crate::net::Provider::new(reqwest::Client::new(), "offline", None, 0);
        let market = Market::new(db.clone(), http.clone(), 7);
        let dart = Dart::new(db.clone(), http);
        let toss = Toss::new(db.clone(), reqwest::Client::new(), None);
        let app = router(App {
            chat: Default::default(),
            cache: Default::default(),
            db,
            market,
            dart,
            toss,
        });
        let call = |request| app.clone().oneshot(request);
        for (path, expected) in [
            ("stocks/invalid/price", 400),
            ("stocks/005930/price", 503),
            ("stocks/005930/orderbook", 503),
            ("stocks/005930/info", 503),
            ("stocks/005930/filings?year=1800", 400),
            ("stocks/005930/filings", 503),
            ("stocks/005930/quarters", 503),
            ("markets/KOSPI/investors", 503),
            ("calendar", 503),
            ("sectors", 503),
            ("sectors/INVALID!/benchmark?oldest=0&latest=1", 400),
            ("stocks/005930/limits", 503),
            ("stocks/005930/warnings", 503),
            ("markets/005930/investors", 400),
        ] {
            let response = call(
                Request::get(format!("/api/v1/{path}"))
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
            assert_eq!(response.status(), expected);
        }
        let status = call(Request::get("/api/v1/market").body(Body::empty()).unwrap())
            .await
            .unwrap();
        assert_eq!(status.status(), 200);
        let chat = call(
            Request::post("/api/v1/chat")
                .body(Body::from("private"))
                .unwrap(),
        )
        .await
        .unwrap();
        assert_eq!(chat.status(), 403);
        let offline = call(
            Request::post("/api/v1/chat")
                .header("host", "localhost")
                .header("content-type", "application/json")
                .header("x-stockdeck-ai", "1")
                .body(Body::from("private"))
                .unwrap(),
        )
        .await
        .unwrap();
        assert_eq!(offline.status(), 503);
        let body = to_bytes(offline.into_body(), 1024).await.unwrap();
        assert!(!String::from_utf8_lossy(&body).contains("private"));
        let bad = call(
            Request::post("/api/v1/sync")
                .header("sec-fetch-site", "cross-site")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
        assert_eq!(bad.status(), 403);
        let missing = call(
            Request::get("/api/v1/stocks/005930/company")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
        assert_eq!(missing.status(), 503);
    }
}
