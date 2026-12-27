//! 종목별 하루 등락률을 공통 거래일에 맞춘다. 관심 목록과 검색 내용은 브라우저에만 둔다.
use crate::{
    error::Result,
    market::Bounds,
    market_context::{RecentDays, recent_days},
};
use postgres::GenericClient;
use serde::Serialize;
use std::collections::HashMap;

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Moves {
    days: Vec<i64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    missing_weekday: Option<i64>,
    published_day: Option<i64>,
    rows: Vec<Row>,
}

#[derive(Clone, Serialize)]
struct Row {
    code: String,
    market: String,
    bps: Vec<Option<Change>>,
}

#[derive(Clone, Copy, Debug, PartialEq, Serialize)]
#[serde(untagged)]
enum Change {
    Value(i64),
    Absent(&'static str),
}

pub fn read(db: &mut impl GenericClient, bounds: Bounds) -> Result<Moves> {
    let RecentDays {
        days,
        missing_weekday,
    } = recent_days(db, bounds, 60)?;
    let columns: HashMap<_, _> = days.iter().enumerate().map(|(i, t)| (*t, i)).collect();
    // 동일 종목이 시장을 옮기면 두 행으로 반환해 날짜별 시장 표본을 보존한다.
    // 직전 일봉 종가로 계산하면 분할 등이 있었던 날의 움직임이 왜곡된다.
    const QUERY: &str = "SELECT p.code, p.market,
            array_agg(p.day ORDER BY p.day DESC),
            array_agg(p.volume>0 ORDER BY p.day DESC),
            array_agg(CASE WHEN m.code IS NOT NULL THEN round(100*m.rate::numeric)::bigint
                           WHEN p.close>p.delta THEN round(10000*p.delta::numeric/(p.close-p.delta))::bigint
                      END ORDER BY p.day DESC),
            max(m.day)
        FROM prices p LEFT JOIN krx_listing_info m ON m.code=p.code AND m.day=p.day
        WHERE p.day=ANY($1)
        GROUP BY p.code,p.market ORDER BY p.code,p.market";
    let mut published_day = None;
    let mut rows = Vec::new();
    for row in db.query(QUERY, &[&days])? {
        let dates: Vec<i64> = row.try_get(2)?;
        let traded: Vec<bool> = row.try_get(3)?;
        let rates: Vec<Option<i64>> = row.try_get(4)?;
        published_day = published_day.or(row.try_get(5)?);
        let mut bps = vec![None; days.len()];
        for ((t, active), rate) in dates.into_iter().zip(traded).zip(rates) {
            bps[columns[&t]] = Some(match (active, rate) {
                (false, _) => Change::Absent("idle"),
                (_, None) => Change::Absent("unknown"),
                (_, Some(n)) => Change::Value(n),
            });
        }
        rows.push(Row {
            code: row.try_get(0)?,
            market: row.try_get(1)?,
            bps,
        });
    }
    Ok(Moves {
        days,
        missing_weekday,
        published_day,
        rows,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::market_context::HistoryCache;

    #[test]
    fn preserves_day_membership_and_distinguishes_zero_halts_and_missing_quotes() {
        let mut db = crate::db::test_client();
        db.batch_execute("INSERT INTO sessions VALUES(1,4,1),(2,3,1),(3,2,1);
          INSERT INTO prices VALUES
            ('000001',1,'KOSDAQ','A',100,100,100,100,0,1,10,100,1),
            ('000001',2,'KOSPI','A',110,110,110,110,10,1,10,100,1),
            ('000001',3,'KOSPI','A',55,55,55,55,0,1,10,100,1),
            ('000002',1,'KOSPI','B',19999,19999,19999,19999,-1,1,10,100,1),
            ('000002',2,'KOSPI','B',0,0,0,19999,0,0,0,100,1),
            ('000003',1,'KOSPI','C',10,10,10,10,10,1,10,100,1),
            ('000003',3,'KOSPI','C',100,100,100,100,2,1,10,100,1),
            ('000004',1,'KOSPI','D',101,101,101,101,-3,1,10,100,1),
            ('000004',2,'KOSPI','D',20001,20001,20001,20001,1,1,10,100,1);
          INSERT INTO krx_listing_info(code,day,division,rate) VALUES ('000003',3,NULL,2.05),('000001',3,NULL,0);").unwrap();
        let bounds = Bounds {
            oldest: 1,
            latest: 3,
        };
        let cache = HistoryCache::default();
        let result = cache
            .cached(&mut db, bounds, |tx| read(tx, bounds))
            .unwrap();
        let doc = serde_json::to_value(&result).unwrap();
        assert_eq!(doc["days"], serde_json::json!([3, 2, 1]));
        assert_eq!(doc["publishedDay"], 3);
        let rows = &doc["rows"];
        assert_eq!(rows[0]["market"], "KOSDAQ");
        assert_eq!(rows[0]["bps"], serde_json::json!([null, null, 0]));
        assert_eq!(rows[1]["market"], "KOSPI");
        assert_eq!(rows[1]["bps"], serde_json::json!([0, 1000, null]));
        assert_eq!(rows[2]["bps"], serde_json::json!([null, "idle", -1]));
        assert_eq!(rows[3]["bps"], serde_json::json!([205, null, "unknown"]));
        assert_eq!(rows[4]["bps"], serde_json::json!([null, 1, -288]));

        let prior = Bounds {
            oldest: 1,
            latest: 2,
        };
        let past = cache.cached(&mut db, prior, |tx| read(tx, prior)).unwrap();
        assert_eq!(past.days, [2, 1]);
        assert_eq!(past.published_day, None);
        db.batch_execute(
            "UPDATE krx_listing_info SET rate=NULL WHERE code='000003';
           UPDATE revisions SET version=version+1 WHERE kind='krx';",
        )
        .unwrap();
        let updated = cache
            .cached(&mut db, bounds, |tx| read(tx, bounds))
            .unwrap();
        assert_eq!(updated.rows[3].bps[0], Some(Change::Absent("unknown")));
    }
}
