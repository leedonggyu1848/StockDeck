use crate::error::{Error, Result};
use time::{
    Date, Duration, OffsetDateTime, format_description::well_known::Rfc3339,
    macros::format_description,
};

pub fn today() -> Date {
    (OffsetDateTime::now_utc() + Duration::hours(9)).date()
}

pub fn now_seconds() -> i64 {
    OffsetDateTime::now_utc().unix_timestamp()
}

pub fn millis(value: OffsetDateTime) -> i64 {
    value.unix_timestamp() * 1000 + i64::from(value.millisecond())
}

pub fn from_millis(value: i64) -> Result<OffsetDateTime> {
    OffsetDateTime::from_unix_timestamp_nanos(i128::from(value) * 1_000_000)
        .map_err(|_| Error::BadRequest)
}

pub fn timestamp(value: &str) -> Result<i64> {
    OffsetDateTime::parse(value, &Rfc3339)
        .map(millis)
        .map_err(|_| Error::InvalidData)
}

// 프론트와 동일하게 KST 09시(UTC 00시)를 일봉 기준 시각으로 쓴다.
pub fn stamp(date: Date) -> i64 {
    date.midnight().assume_utc().unix_timestamp() * 1000
}

// 두 조회 기록 사이에서 주말을 뺀 날짜만 찾는다. 0건 응답도 조회 기록이다.
pub fn weekdays_between(after: i64, before: i64) -> Result<impl Iterator<Item = i64>> {
    let start = from_millis(after)?.date();
    Ok(std::iter::successors(start.next_day(), |d| d.next_day())
        .map(|date| (date, stamp(date)))
        .take_while(move |(_, t)| *t < before)
        .filter_map(|(date, t)| (date.weekday().number_from_monday() <= 5).then_some(t)))
}

pub fn compact(date: Date) -> String {
    format!(
        "{:04}{:02}{:02}",
        date.year(),
        u8::from(date.month()),
        date.day()
    )
}

pub fn parse(value: &str) -> Result<Date> {
    Date::parse(value, format_description!("[year][month][day]")).map_err(|_| Error::InvalidData)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn preserves_calendar_days_and_subsecond_precision() {
        let day = parse("20240229").unwrap();
        assert_eq!(compact(day), "20240229");
        assert!(parse("20230229").is_err());
        assert_eq!(stamp(day), timestamp("2024-02-29T09:00:00+09:00").unwrap());
        for ms in [-1, 0, 1, stamp(day) + 999] {
            assert_eq!(millis(from_millis(ms).unwrap()), ms);
        }
    }
}
