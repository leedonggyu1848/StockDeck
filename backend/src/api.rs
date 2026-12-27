use axum::{
    Json, Router,
    extract::{DefaultBodyLimit, MatchedPath, Path, Query, Request, State},
    http::{HeaderMap, StatusCode, header, uri::Authority},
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
        .route("/market/sessions", get(market_sessions))
        .route("/market/quality", get(market_quality))
        .route("/market/verify", post(verify_market))
        .route("/market/day/{day}", get(market_day))
        .route("/market/context", get(market_context))
        .route("/market/weights", get(market_weights))
        .route("/market/moves", get(market_moves))
        .route("/market/calendar", get(market_calendar))
        .route("/benchmarks", get(benchmarks))
        .route("/backtest", post(simulate))
        .route("/backtest/verify", post(verify_selection))
        .route("/patterns", post(search))
        .route("/sync", post(refresh))
        .route("/sync/stop", post(stop))
        .route("/stocks/{code}/candles", get(candles))
        .route("/stocks/{code}/non-bar-prices", get(non_bar_prices))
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
        .layer(middleware::from_fn(local_only))
        .with_state(app)
}

// The browser-facing port can differ from the listener (Compose or Vite).
// Compare Origin to the original local Host, never a forwarded header.
pub(crate) fn local_request(headers: &HeaderMap) -> bool {
    let mut hosts = headers.get_all(header::HOST).iter();
    let Some(host) = hosts.next().and_then(|h| h.to_str().ok()) else {
        return false;
    };
    hosts.next().is_none()
        && !host.contains('@')
        && host.parse::<Authority>().is_ok_and(|a| {
            matches!(a.host(), "localhost" | "127.0.0.1" | "[::1]")
                && (host == a.host() || a.port_u16().is_some())
        })
        && headers.get_all(header::ORIGIN).iter().all(|value| {
            value
                .to_str()
                .is_ok_and(|origin| origin.strip_prefix("http://") == Some(host))
        })
        && headers
            .get_all("sec-fetch-site")
            .iter()
            .all(|site| site == "same-origin" || site == "none")
}

async fn local_only(req: Request, next: Next) -> Response {
    if !local_request(req.headers()) {
        return StatusCode::FORBIDDEN.into_response();
    }
    let mut res = next.run(req).await;
    let headers = res.headers_mut();
    headers.insert(header::CONTENT_SECURITY_POLICY, header::HeaderValue::from_static(
        "default-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:",
    ));
    headers.insert(
        header::X_CONTENT_TYPE_OPTIONS,
        header::HeaderValue::from_static("nosniff"),
    );
    headers.insert(
        header::REFERRER_POLICY,
        header::HeaderValue::from_static("no-referrer"),
    );
    res
}

async fn log_api(req: Request, next: Next) -> Response {
    let start = Instant::now();
    let route = req
        .extensions()
        .get::<MatchedPath>()
        .map(|p| p.as_str().to_owned())
        .unwrap_or_default();
    let method = req.method().clone();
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
    Ok(Json(status_for(&app, snapshot, sync)))
}

fn status_for(app: &App, snapshot: market::Snapshot, sync: market::Progress) -> Status {
    Status {
        snapshot,
        sync,
        dart_configured: app.dart.configured(),
        toss_configured: app.toss.configured(),
    }
}

#[derive(Serialize)]
struct Catalog {
    status: Status,
    listings: Vec<market::Listing>,
    archive: Vec<market::Listing>,
}

async fn catalog(State(app): State<App>) -> Result<Json<Catalog>> {
    let sync = app.market.progress();
    let cache = app.cache.clone();
    let (snapshot, rows) = app
        .db
        .run(move |db| {
            let mut slot = cache.catalog.lock().unwrap();
            crate::db::read_snapshot(db, |db| {
                let snapshot = market::snapshot(db)?;
                let latest = snapshot.latest;
                let version = crate::analysis::revision(db, false)?;
                if let Some((v, day, rows)) = &*slot
                    && *v == version
                    && *day == latest
                {
                    return Ok((snapshot, rows.clone()));
                }
                let rows = market::catalog(db, latest)?;
                *slot = Some((version, latest, rows.clone()));
                Ok((snapshot, rows))
            })
        })
        .await?;
    let latest = snapshot.latest;
    let status = status_for(&app, snapshot, sync);
    let (listings, archive) = rows.into_iter().partition(|row| Some(row.time) == latest);
    Ok(Json(Catalog {
        status,
        listings,
        archive,
    }))
}

async fn verify_market(State(app): State<App>) -> Result<Json<crate::market_verify::Report>> {
    app.market.verify().await.map(Json)
}

async fn market_quality(State(app): State<App>) -> Result<Json<crate::market_quality::Quality>> {
    // 전체 시세를 순회하는 검사끼리만 직렬화한다.
    static CHECKS: tokio::sync::Semaphore = tokio::sync::Semaphore::const_new(1);
    let permit = CHECKS
        .acquire()
        .await
        .map_err(|_| crate::error::Error::Internal)?;
    app.db
        .run(move |db| {
            let _permit = permit;
            crate::market_quality::inspect(db)
        })
        .await
        .map(Json)
}

async fn market_sessions(
    State(app): State<App>,
) -> Result<Json<Vec<crate::market_context::Session>>> {
    app.db.run(crate::market_context::sessions).await.map(Json)
}

async fn market_day(
    State(app): State<App>,
    Path(day): Path<i64>,
) -> Result<Json<Vec<market::Listing>>> {
    app.db
        .run(move |db| market::on_day(db, day))
        .await
        .map(Json)
}

async fn market_calendar(
    State(app): State<App>,
    Query(bounds): Query<Bounds>,
) -> Result<Json<Vec<crate::market_calendar::Breadth>>> {
    let cache = app.cache.clone();
    app.db
        .run(move |db| cache.calendar.load(db, bounds))
        .await
        .map(Json)
}

async fn market_context(
    State(app): State<App>,
    Query(bounds): Query<Bounds>,
) -> Result<Json<crate::market_context::Context>> {
    let cache = app.cache.clone();
    app.db
        .run(move |db| cache.context.load(db, bounds))
        .await
        .map(Json)
}

async fn market_weights(
    State(app): State<App>,
    Query(bounds): Query<Bounds>,
) -> Result<Json<crate::market_weights::Weights>> {
    let cache = app.cache.clone();
    app.db
        .run(move |db| {
            cache
                .weights
                .cached(db, bounds, |tx| crate::market_weights::read(tx, bounds))
        })
        .await
        .map(Json)
}

async fn market_moves(
    State(app): State<App>,
    Query(bounds): Query<Bounds>,
) -> Result<Json<crate::market_moves::Moves>> {
    let cache = app.cache.clone();
    app.db
        .run(move |db| {
            cache
                .moves
                .cached(db, bounds, |tx| crate::market_moves::read(tx, bounds))
        })
        .await
        .map(Json)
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

async fn non_bar_prices(
    State(app): State<App>,
    Path(code): Path<String>,
    Query(bounds): Query<Bounds>,
) -> Result<Json<Vec<market::NonBarPrice>>> {
    app.db
        .run(move |db| market::non_bar_prices(db, &code, bounds))
        .await
        .map(Json)
}

async fn company(
    State(app): State<App>,
    Path(code): Path<String>,
) -> Result<Json<Cached<Profile>>> {
    app.dart.company(&code).await.map(Json)
}

#[derive(Deserialize)]
struct YearQuery {
    year: Option<i32>,
}

async fn filings(
    State(app): State<App>,
    Path(code): Path<String>,
    Query(query): Query<YearQuery>,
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
    Query(query): Query<YearQuery>,
) -> Result<Json<Cached<Vec<Annual>>>> {
    match query.year {
        Some(year) => app.dart.annual_for(&code, year).await.map(Json),
        None => app.dart.financials(&code).await.map(Json),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::{
        body::{Body, to_bytes},
        http::Request,
    };
    use tower::ServiceExt;

    #[test]
    fn requires_local_host_and_matching_browser_origin() {
        let mut headers = HeaderMap::new();
        assert!(!local_request(&headers));
        for host in ["127.0.0.1:4173", "[::1]:5173", "localhost"] {
            headers.insert("host", host.parse().unwrap());
            headers.insert("origin", format!("http://{host}").parse().unwrap());
            assert!(local_request(&headers));
        }
        headers.remove("origin");
        for host in [
            "localhost.example.org",
            "user@localhost",
            "localhost:99999",
            "localhost:bad",
        ] {
            headers.insert("host", host.parse().unwrap());
            assert!(!local_request(&headers));
        }
    }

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
        let call = |mut request: Request<Body>| {
            request
                .headers_mut()
                .entry(header::HOST)
                .or_insert(header::HeaderValue::from_static("localhost"));
            app.clone().oneshot(request)
        };
        for path in ["/", "/api/v1/status", "/api/v1/chat/status"] {
            let blocked = call(
                Request::get(path)
                    .header("host", "example.org")
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
            assert_eq!(blocked.status(), 403);
        }
        for (name, value) in [
            ("origin", "null"),
            ("origin", "http://localhost:5000"),
            ("sec-fetch-site", "same-site"),
        ] {
            let blocked = call(
                Request::post("/api/v1/sync")
                    .header(name, value)
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
            assert_eq!(blocked.status(), 403);
        }
        for (path, expected) in [
            ("market/quality", 200),
            ("market/calendar?oldest=0&latest=1", 200),
            ("market/calendar?oldest=2&latest=1", 400),
            ("market/weights?oldest=2&latest=1", 400),
            ("market/weights?oldest=0&latest=1", 409),
            ("market/moves?oldest=2&latest=1", 400),
            ("market/moves?oldest=0&latest=1", 409),
            ("stocks/005930/non-bar-prices?oldest=0&latest=1", 200),
            ("stocks/005930/non-bar-prices?oldest=2&latest=1", 400),
            ("stocks/invalid/non-bar-prices?oldest=0&latest=1", 400),
            ("stocks/invalid/price", 400),
            ("stocks/005930/price", 503),
            ("stocks/005930/orderbook", 503),
            ("stocks/005930/info", 503),
            ("stocks/005930/filings?year=1800", 400),
            ("stocks/005930/filings", 503),
            ("stocks/005930/quarters", 503),
            ("stocks/005930/financials?year=2020", 503),
            ("stocks/005930/financials?year=2014", 400),
            ("stocks/005930/financials?year=9999", 400),
            ("stocks/INVALID/financials?year=2020", 400),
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
        assert_eq!(status.headers()[header::X_CONTENT_TYPE_OPTIONS], "nosniff");
        assert!(
            status.headers()[header::CONTENT_SECURITY_POLICY]
                .to_str()
                .unwrap()
                .contains("frame-ancestors 'none'")
        );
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
