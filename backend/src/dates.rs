use crate::error::{Error, Result};
use chrono::{Duration, NaiveDate, Utc};

pub fn today() -> NaiveDate {
    (Utc::now() + Duration::hours(9)).date_naive()
}

// 프론트와 동일하게 KST 09시(UTC 00시)를 일봉 기준 시각으로 쓴다.
pub fn stamp(date: NaiveDate) -> i64 {
    date.and_time(chrono::NaiveTime::MIN)
        .and_utc()
        .timestamp_millis()
}

pub fn parse(value: &str) -> Result<NaiveDate> {
    NaiveDate::parse_from_str(value, "%Y%m%d").map_err(|_| Error::InvalidData)
}
