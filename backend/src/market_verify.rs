//! 최신 거래일의 원본을 다시 요청해 대조한다. 저장된 시세나 조회 기록은 고치지 않는다.
use crate::{
    data_go_kr::{self, Quote},
    dates,
    db::Db,
    error::{Error, Result},
    net::Provider,
};
use postgres::{Client, Row};
use serde::Serialize;
use std::collections::BTreeMap;

struct Stored {
    day: i64,
    rows: BTreeMap<String, Row>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Report {
    day: i64,
    checked: i64,
    stored: usize,
    portal: usize,
    equal: usize,
    different: usize,
    only_stored: Vec<String>,
    only_portal: Vec<String>,
    examples: Vec<Difference>,
}

#[derive(Serialize)]
struct Difference {
    code: String,
    field: &'static str,
    stored: String,
    portal: String,
}

fn latest(db: &mut Client) -> Result<Stored> {
    // 공표 등락률은 최신 거래일에만 남으므로 한 스냅샷에서 읽고 HTTP 대기 전에 연결을 반환한다.
    crate::db::read_snapshot(db, |tx| {
        let day = tx
            .query_one("SELECT max(day) FROM sessions WHERE count>0", &[])?
            .try_get::<_, Option<i64>>(0)?
            .ok_or(Error::BadRequest)?;
        let mut rows = BTreeMap::new();
        for row in tx.query(
            "SELECT code, name, market, open, high, low, close, delta, volume, amount, cap, shares, rate
             FROM prices LEFT JOIN krx_listing_info USING(day, code) WHERE day=$1",
            &[&day],
        )? {
            rows.insert(row.try_get("code")?, row);
        }
        Ok(Stored { day, rows })
    })
}

fn compare(mut data: Stored, mut quotes: Vec<Quote>) -> Result<Report> {
    let mut report = Report {
        day: data.day,
        checked: dates::now_seconds() * 1000,
        stored: data.rows.len(),
        portal: quotes.len(),
        equal: 0,
        different: 0,
        only_stored: vec![],
        only_portal: vec![],
        examples: vec![],
    };
    quotes.sort_unstable_by(|a, b| a.code.cmp(&b.code));
    for q in quotes {
        let Some(row) = data.rows.remove(&q.code) else {
            report.only_portal.push(q.code);
            continue;
        };
        let mut changed = false;
        let mut record = |field, stored, portal| {
            changed = true;
            if report.examples.len() < 12 {
                report.examples.push(Difference {
                    code: q.code.clone(),
                    field,
                    stored,
                    portal,
                });
            }
        };
        for (field, key, value) in [
            ("종목명", "name", q.name.as_str()),
            ("시장", "market", q.market),
        ] {
            let stored: &str = row.try_get(key)?;
            if value != stored {
                record(field, stored.into(), value.into());
            }
        }
        for (field, key, value) in [
            ("시가", "open", q.open),
            ("고가", "high", q.high),
            ("저가", "low", q.low),
            ("종가", "close", q.close),
            ("전일 대비", "delta", q.delta),
            ("거래량", "volume", q.volume),
            ("거래대금", "amount", q.amount),
            ("시가총액", "cap", q.cap),
            ("상장주식 수", "shares", q.shares),
        ] {
            let stored: i64 = row.try_get(key)?;
            if value != stored {
                record(field, stored.to_string(), value.to_string());
            }
        }
        let rate: Option<f64> = row.try_get("rate")?;
        if rate != q.rate {
            let format = |r: Option<f64>| r.map_or_else(|| "없음".into(), |v| format!("{v}%"));
            record("등락률", format(rate), format(q.rate));
        }
        if changed {
            report.different += 1;
        } else {
            report.equal += 1;
        }
    }
    report.only_stored = data.rows.into_keys().collect();
    Ok(report)
}

pub async fn verify(db: &Db, portal: &Provider) -> Result<Report> {
    static CHECK: tokio::sync::Semaphore = tokio::sync::Semaphore::const_new(1);
    let _permit = CHECK.try_acquire().map_err(|_| Error::Busy)?;
    if !portal.configured() {
        return Err(Error::MissingKey);
    }
    let data = db.run(latest).await?;
    let quotes = data_go_kr::quotes(portal, dates::from_millis(data.day)?.date()).await?;
    compare(data, quotes)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn quote(code: &str) -> Quote {
        Quote {
            code: code.into(),
            name: "A".into(),
            market: "KOSPI",
            division: None,
            rate: Some(5.0),
            open: 101,
            high: 108,
            low: 99,
            close: 105,
            delta: 5,
            volume: 3,
            amount: 320,
            cap: 9007199254740993,
            shares: 10,
        }
    }

    #[test]
    fn compares_one_snapshot_with_exact_amounts_and_distinguishes_missing_codes() {
        let mut db = crate::db::test_client();
        assert!(matches!(latest(&mut db), Err(Error::BadRequest)));
        db.batch_execute(
            "INSERT INTO sessions VALUES(1,1,1),(2,2,1),(3,0,1);
            INSERT INTO prices VALUES
              ('000003',1,'KOSPI','C',101,108,99,105,5,3,320,900,10),
              ('000001',2,'KOSPI','A',101,108,99,105,5,3,320,9007199254740993,10),
              ('000002',2,'KOSPI','A',101,108,99,105,5,3,320,900,10);
            INSERT INTO krx_listing_info VALUES ('000001',2,NULL,5);",
        )
        .unwrap();
        let stored = latest(&mut db).unwrap();
        let result = compare(stored, vec![quote("000001"), quote("000003")]).unwrap();
        assert_eq!(
            (
                result.day,
                result.stored,
                result.portal,
                result.equal,
                result.different
            ),
            (2, 2, 2, 1, 0)
        );
        assert_eq!(result.only_stored, ["000002"]);
        assert_eq!(result.only_portal, ["000003"]);
        let mut changed = quote("000001");
        changed.cap -= 1;
        let report = compare(latest(&mut db).unwrap(), vec![changed, quote("000002")]).unwrap();
        assert_eq!((report.different, report.equal), (2, 0));
        assert_eq!(report.examples.len(), 3);
        assert_eq!(report.examples[0].stored, "9007199254740993");
        assert_eq!(report.examples[0].portal, "9007199254740992");
        assert_eq!(report.examples[2].field, "등락률");
        assert_eq!(report.examples[2].stored, "없음");
        let empty = compare(latest(&mut db).unwrap(), vec![]).unwrap();
        assert_eq!(empty.only_stored, ["000001", "000002"]);
    }
}
