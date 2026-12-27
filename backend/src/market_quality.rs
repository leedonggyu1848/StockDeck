//! 사용자가 요청할 때만 저장 범위를 읽는다. 수집 중에도 검사 시작 시점의 한 스냅샷을 쓴다.
use crate::{dates, error::Result};
use postgres::{Client, IsolationLevel};
use serde::Serialize;

#[derive(Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Quality {
    checked: i64,
    first: Option<i64>,
    through: Option<i64>,
    latest: Option<i64>,
    days: i64,
    empty: i64,
    quotes: i64,
    bars: i64,
    idle: i64,
    no_range: i64,
    unchecked: Vec<i64>,
    issues: Vec<Issue>,
    exclusions: Vec<Exclusion>,
    rates: Rates,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Issue {
    time: i64,
    recorded: Option<i64>,
    actual: i64,
    bars: i64,
    patterns: i64,
    missing_market: bool,
    invalid: i64,
}

#[derive(Serialize)]
struct Exclusion {
    time: i64,
    codes: Vec<String>,
}

#[derive(Default, Serialize)]
struct Rates {
    traded: i64,
    missing: i64,
    different: i64,
}

pub fn inspect(db: &mut Client) -> Result<Quality> {
    let mut tx = db
        .build_transaction()
        .isolation_level(IsolationLevel::RepeatableRead)
        .read_only(true)
        .start()?;
    let mut result = Quality {
        checked: dates::now_seconds() * 1000,
        ..Quality::default()
    };
    for row in tx.query(include_str!("market_quality.sql"), &[])? {
        let time = row.try_get(0)?;
        let recorded: Option<i64> = row.try_get(1)?;
        let actual: i64 = row.try_get(2)?;
        let bars: i64 = row.try_get(4)?;
        let patterns: i64 = row.try_get(5)?;
        let missing_market = !row.try_get::<_, bool>(6)?;
        let mut codes: Vec<String> = row.try_get(7)?;
        let invalid: i64 = row.try_get(8)?;
        if let Some(last) = result.through {
            // 휴장이나 공표 대기로 0건이었던 날은 이미 확인한 날이다.
            let mut date = dates::from_millis(last)?.date();
            while let Some(next) = date.next_day() {
                if dates::stamp(next) >= time {
                    break;
                }
                if next.weekday().number_from_monday() <= 5 {
                    result.unchecked.push(dates::stamp(next));
                }
                date = next;
            }
        }
        result.first.get_or_insert(time);
        result.through = Some(time);
        if actual > 0 {
            result.latest = Some(time);
            result.days += 1;
        } else if recorded == Some(0) {
            result.empty += 1;
        }
        result.quotes += actual;
        result.bars += bars;
        result.idle += row.try_get::<_, i64>(3)?;
        if !codes.is_empty() {
            codes.sort_unstable();
            result.no_range += codes.len() as i64;
            result.exclusions.push(Exclusion { time, codes });
        }
        if recorded != Some(actual) || bars != patterns || missing_market || invalid > 0 {
            result.issues.push(Issue {
                time,
                recorded,
                actual,
                bars,
                patterns,
                missing_market,
                invalid,
            });
        }
    }
    if let Some(day) = result.latest {
        // 공표 등락률은 가장 최근 날짜에만 보관한다. 미거래 종목은 비교하지 않는다.
        let row = tx.query_one(
            "SELECT count(*), count(*) FILTER (WHERE rate IS NULL),
             count(*) FILTER (WHERE rate IS NOT NULL AND (close<=delta OR
               rate<>round(100*delta::numeric/nullif(close::numeric-delta,0),2)::float8))
             FROM prices LEFT JOIN krx_listing_info USING(day,code)
             WHERE day=$1 AND volume>0",
            &[&day],
        )?;
        result.rates = Rates {
            traded: row.try_get(0)?,
            missing: row.try_get(1)?,
            different: row.try_get(2)?,
        };
    }
    tx.commit()?;
    Ok(result)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn distinguishes_an_empty_check_from_a_gap_and_missing_ranges_from_invalid_bars() {
        let mut db = crate::db::test_client();
        let friday = dates::stamp(dates::parse("20250103").unwrap());
        let monday = dates::stamp(dates::parse("20250106").unwrap());
        let tuesday = dates::stamp(dates::parse("20250107").unwrap());
        let wednesday = dates::stamp(dates::parse("20250108").unwrap());
        let empty = inspect(&mut db).unwrap();
        assert_eq!(empty.first, None);
        assert_eq!(empty.latest, None);
        db.batch_execute(&format!(
           "INSERT INTO sessions VALUES({friday},4,1),({monday},0,1),({wednesday},0,1);
            INSERT INTO prices VALUES
              ('000001',{friday},'KOSPI','A',101,108,99,105,5,3,320,900,10),
              ('000002',{friday},'KOSDAQ','B',100,108,99,100,0,1,100,200,2),
              ('000003',{friday},'KOSDAQ','C',0,0,0,210,10,1,210,900,4),
              ('000004',{friday},'KOSPI','D',0,0,0,100,0,0,0,800,8);
            INSERT INTO pattern_days VALUES ({friday},ARRAY['000001','000002'],ARRAY[105,100],ARRAY[3,1]);
            INSERT INTO krx_listing_info VALUES ('000001',{friday},NULL,5),('000002',{friday},NULL,1);"
        )).unwrap();
        let result = inspect(&mut db).unwrap();
        assert_eq!(result.first, Some(friday));
        assert_eq!(result.latest, Some(friday));
        assert_eq!(result.through, Some(wednesday));
        assert_eq!((result.empty, result.days), (2, 1));
        assert_eq!(result.unchecked, [tuesday]);
        assert_eq!(
            (result.quotes, result.idle, result.no_range, result.bars),
            (4, 1, 1, 2)
        );
        assert_eq!(result.exclusions[0].codes, ["000003"]);
        assert!(result.issues.is_empty());
        assert_eq!(
            (
                result.rates.traded,
                result.rates.missing,
                result.rates.different
            ),
            (3, 1, 1)
        );
        db.batch_execute(&format!(
            "DELETE FROM sessions WHERE day={friday};
             DELETE FROM pattern_days;
             INSERT INTO prices VALUES('000001',{tuesday},'KOSPI','A',90,70,65,95,1,2,184,900,10);
             INSERT INTO sessions VALUES({tuesday},2,1);"
        ))
        .unwrap();
        let changed = inspect(&mut db).unwrap();
        assert_eq!(changed.issues.len(), 2);
        let missing = &changed.issues[0];
        assert_eq!(missing.recorded, None);
        assert_eq!((missing.actual, missing.bars, missing.patterns), (4, 2, 0));
        let bad = &changed.issues[1];
        assert!(bad.missing_market);
        assert_eq!((bad.actual, bad.recorded, bad.invalid), (1, Some(2), 1));
        assert!(changed.unchecked.is_empty());
    }
}
