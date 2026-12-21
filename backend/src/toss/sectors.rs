//! 토스증권 섹터의 현재 국내 구성 종목과 저장된 KRX 일봉을 결합한다.
//! 과거 편입 이력은 없으므로 공인 지수와 구분한다.
use super::{Group, Toss};
use crate::{
    api::App,
    benchmarks, dates,
    db::valid_code,
    error::{Error, Result},
    market::Bounds,
};
use axum::{
    Json,
    extract::{Path, Query, State},
};
use serde::{Deserialize, Serialize};

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct Sector {
    sector_id: String,
    name: String,
    depth: u8,
    parent_sector_id: Option<String>,
}

#[derive(Serialize, Deserialize)]
struct Catalog {
    sectors: Vec<Sector>,
}
#[derive(Deserialize)]
struct Stock {
    symbol: String,
}
#[derive(Deserialize)]
struct Constituents {
    stocks: Vec<Stock>,
}

#[derive(Serialize)]
pub(super) struct Comparison {
    name: String,
    symbols: Vec<String>,
    points: Vec<benchmarks::Point>,
}

impl Toss {
    async fn sector_list(&self) -> Result<Vec<Sector>> {
        let key = "toss.sectors".to_owned();
        if let Some(catalog) = self.db.cached(key.clone(), 86400).await? {
            return Ok(catalog);
        }
        let data: Catalog = self.http.get(Group::Sector, "sectors", &[]).await?;
        self.db.save(key, &data.sectors).await?;
        Ok(data.sectors)
    }
    async fn members(&self, id: &str) -> Result<Vec<String>> {
        let key = format!("toss.sector.kr.{id}");
        if let Some(cached) = self.db.cached(key.clone(), 86400).await? {
            return Ok(cached);
        }
        let path = format!("sectors/{id}/stocks");
        let rows: Constituents = self
            .http
            .get(Group::Sector, &path, &[("marketCountry", "KR")])
            .await?;
        let symbols = rows
            .stocks
            .into_iter()
            .map(|s| s.symbol)
            .filter(|s| valid_code(s))
            .collect::<Vec<_>>();
        self.db.save(key, &symbols).await?;
        Ok(symbols)
    }
}

pub(super) async fn sectors(State(app): State<App>) -> Result<Json<Vec<Sector>>> {
    app.toss.sector_list().await.map(Json)
}

pub(super) async fn compare(
    State(app): State<App>,
    Path(id): Path<String>,
    Query(bounds): Query<Bounds>,
) -> Result<Json<Comparison>> {
    if id.is_empty()
        || id.len() > 40
        || !id
            .bytes()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, b'_' | b'-'))
        || bounds.oldest < 0
        || bounds.oldest > bounds.latest
        || bounds.latest > dates::stamp(dates::today())
    {
        return Err(Error::BadRequest);
    }
    let sector = app
        .toss
        .sector_list()
        .await?
        .into_iter()
        .find(|s| s.sector_id == id)
        .ok_or(Error::NotFound)?;
    let symbols = app.toss.members(&id).await?;
    app.db
        .run(move |db| {
            let points = benchmarks::sector(db, bounds, &symbols)?;
            Ok(Json(Comparison {
                name: sector.name,
                symbols,
                points,
            }))
        })
        .await
}
