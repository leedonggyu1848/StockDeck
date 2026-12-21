use super::Group;
use crate::{
    api::App,
    dates,
    error::{Error, Result},
};
use axum::{Json, extract::State};
use serde::{Deserialize, Serialize};

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
struct Hours {
    start_time: String,
    end_time: String,
}

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
struct Schedule {
    pre_market: Option<Hours>,
    regular_market: Option<Hours>,
    after_market: Option<Hours>,
}

#[derive(Deserialize, Serialize)]
struct Day {
    date: String,
    integrated: Option<Schedule>,
}

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct Calendar {
    today: Day,
    previous_business_day: Day,
    next_business_day: Day,
}

pub(super) async fn calendar(State(app): State<App>) -> Result<Json<Calendar>> {
    let today = dates::today().to_string();
    let key = format!("toss.calendar.{today}");
    if let Some(cached) = app.db.cached(key.clone(), 3600).await? {
        return Ok(Json(cached));
    }
    let value: Calendar = app
        .toss
        .http
        .get(Group::Calendar, "market-calendar/KR", &[("date", &today)])
        .await?;
    if value.today.date != today {
        return Err(Error::InvalidData);
    }
    app.db.save(key, &value).await?;
    Ok(Json(value))
}
