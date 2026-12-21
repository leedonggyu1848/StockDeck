mod client;
mod flows;
mod quotes;
mod series;
pub(crate) use series::stored_bars;

use crate::{
    api::App,
    db::{Db, valid_code},
    error::{Error, Result},
};
use axum::{Router, routing::get};
use client::{Group, Transport};
use std::sync::Arc;

#[derive(Clone)]
pub struct Toss {
    db: Db,
    http: Arc<Transport>,
}

impl Toss {
    pub fn new(db: Db, http: reqwest::Client, credentials: Option<(String, String)>) -> Self {
        Self {
            db,
            http: Arc::new(Transport::new(http, credentials)),
        }
    }
    pub fn configured(&self) -> bool {
        self.http.configured()
    }
}

fn check_stock(code: &str) -> Result<()> {
    if valid_code(code) && code.as_bytes()[0].is_ascii_digit() {
        Ok(())
    } else {
        Err(Error::BadRequest)
    }
}

pub fn routes() -> Router<App> {
    Router::new()
        .route("/stocks/{code}/price", get(quotes::price))
        .route("/stocks/{code}/orderbook", get(quotes::orderbook))
        .route("/stocks/{code}/info", get(quotes::info))
        .route("/stocks/{code}/flows", get(flows::history))
        .route("/series/{symbol}", get(series::chart))
}
