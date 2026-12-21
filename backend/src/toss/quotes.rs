use super::{Group, check_stock};
use crate::{
    api::App,
    error::{Error, Result},
};
use axum::{
    Json,
    extract::{Path, State},
};
use serde::{Deserialize, Serialize};

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct Price {
    symbol: String,
    timestamp: Option<String>,
    last_price: String,
    currency: String,
}

#[derive(Deserialize, Serialize)]
struct Level {
    price: String,
    volume: String,
}

#[derive(Deserialize, Serialize)]
pub(super) struct Orderbook {
    timestamp: Option<String>,
    currency: String,
    asks: Vec<Level>,
    bids: Vec<Level>,
}

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct Info {
    symbol: String,
    english_name: String,
    isin_code: String,
    market: String,
    security_type: String,
    is_common_share: bool,
    list_date: Option<String>,
    korean_market_detail: Option<Details>,
}

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
struct Details {
    nxt_supported: bool,
    krx_trading_suspended: bool,
    nxt_trading_suspended: Option<bool>,
    #[serde(default)]
    liquidation_trading: Option<bool>,
}

pub(super) fn valid_number(s: &str) -> bool {
    s.parse::<f64>().is_ok_and(|n| n.is_finite() && n >= 0.)
}

impl Orderbook {
    pub(super) fn validate(&self) -> Result<()> {
        if self.currency != "KRW"
            || self
                .asks
                .iter()
                .chain(&self.bids)
                .any(|r| !valid_number(&r.price) || !valid_number(&r.volume))
        {
            return Err(Error::InvalidData);
        }
        Ok(())
    }
}

pub(super) async fn price(State(app): State<App>, Path(code): Path<String>) -> Result<Json<Price>> {
    check_stock(&code)?;
    let prices: Vec<Price> = app
        .toss
        .http
        .get(Group::Quotes, "prices", &[("symbols", &code)])
        .await?;
    let price = prices
        .into_iter()
        .find(|p| p.symbol == code)
        .ok_or(Error::NotFound)?;
    if price.currency != "KRW" || !valid_number(&price.last_price) {
        return Err(Error::InvalidData);
    }
    Ok(Json(price))
}

pub(super) async fn orderbook(
    State(app): State<App>,
    Path(code): Path<String>,
) -> Result<Json<Orderbook>> {
    check_stock(&code)?;
    let book: Orderbook = app
        .toss
        .http
        .get(Group::Quotes, "orderbook", &[("symbol", &code)])
        .await?;
    book.validate()?;
    Ok(Json(book))
}

pub(super) async fn info(State(app): State<App>, Path(code): Path<String>) -> Result<Json<Info>> {
    check_stock(&code)?;
    let name = format!("toss.info.{code}");
    if let Some(info) = app.toss.db.cached(name.clone(), 3600).await? {
        return Ok(Json(info));
    }
    let stocks: Vec<Info> = app
        .toss
        .http
        .get(Group::Stock, "stocks", &[("symbols", &code)])
        .await?;
    let info = stocks
        .into_iter()
        .find(|p| p.symbol == code)
        .ok_or(Error::NotFound)?;
    app.toss.db.save(name, &info).await?;
    Ok(Json(info))
}

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct Limits {
    timestamp: String,
    upper_limit_price: Option<String>,
    lower_limit_price: Option<String>,
    currency: String,
}

pub(super) async fn limits(
    State(app): State<App>,
    Path(code): Path<String>,
) -> Result<Json<Limits>> {
    check_stock(&code)?;
    let result: Limits = app
        .toss
        .http
        .get(Group::Quotes, "price-limits", &[("symbol", &code)])
        .await?;
    if result.currency != "KRW" {
        return Err(Error::InvalidData);
    }
    Ok(Json(result))
}

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct Warning {
    warning_type: String,
    exchange: Option<String>,
    start_date: Option<String>,
    end_date: Option<String>,
}

pub(super) async fn warnings(
    State(app): State<App>,
    Path(code): Path<String>,
) -> Result<Json<Vec<Warning>>> {
    check_stock(&code)?;
    let path = format!("stocks/{code}/warnings");
    app.toss.http.get(Group::Stock, &path, &[]).await.map(Json)
}
