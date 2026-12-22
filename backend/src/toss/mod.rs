mod calendar;
mod client;
mod flows;
mod investors;
mod quotes;
mod rankings;
mod sectors;
mod series;
mod stream;
pub(crate) use series::stored_bars;

use crate::{
    api::App,
    db::{Db, valid_code},
    error::{Error, Result},
};
use axum::{
    Router,
    routing::{get, post},
};
use client::{Group, Transport};
use std::sync::Arc;

#[derive(Clone)]
pub struct Toss {
    db: Db,
    http: Arc<Transport>,
    feed: stream::Hub,
    requests: crate::net::KeyLocks,
}

impl Toss {
    pub fn new(db: Db, http: reqwest::Client, credentials: Option<(String, String)>) -> Self {
        let http = Arc::new(Transport::new(http, credentials));
        Self {
            db,
            feed: stream::Hub::new(http.clone()),
            requests: Default::default(),
            http,
        }
    }
    pub fn stop(&self) {
        self.feed.stop();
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
        .route("/stream", get(stream::subscribe))
        .route("/sectors", get(sectors::sectors))
        .route("/sectors/{id}/benchmark", get(sectors::compare))
        .route("/calendar", get(calendar::calendar))
        .route("/rankings/investors", get(rankings::investors))
        .route("/stocks/{code}/limits", get(quotes::limits))
        .route("/stocks/{code}/warnings", get(quotes::warnings))
        .route("/markets/{market}/investors", get(investors::market))
        .route("/stocks/{code}/price", get(quotes::price))
        .route("/stocks/{code}/orderbook", get(quotes::orderbook))
        .route("/stocks/{code}/info", get(quotes::info))
        .route("/stocks/{code}/flows", get(flows::history))
        .route("/series/daily", post(series::batch::daily_batch))
        .route("/series/{symbol}", get(series::chart))
}
