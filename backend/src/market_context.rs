//! 화면에 적용된 마지막 거래일을 고정하고 최근 60거래일과 비교한다.
use crate::{
    error::{Error, Result},
    market::Bounds,
};
use postgres::Client;
use serde::Serialize;
use std::collections::BTreeMap;

#[derive(Serialize)]
pub struct Context {
    days: Vec<i64>,
    breadth: Vec<Breadth>,
    activity: BTreeMap<String, Activity>,
}

#[derive(Serialize)]
struct Breadth {
    time: i64,
    market: String,
    up: i64,
    flat: i64,
    down: i64,
    amount: i64,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Activity {
    close5: Option<i64>,
    close20: Option<i64>,
    close60: Option<i64>,
    mean_volume: Option<f64>,
    mean_amount: Option<f64>,
    high20: Option<i64>,
    low20: Option<i64>,
}

pub fn read(db: &mut Client, bounds: Bounds) -> Result<Context> {
    if bounds.oldest < 0 || bounds.oldest > bounds.latest {
        return Err(Error::BadRequest);
    }
    // 거래일 목록을 한 번만 결정한다. 개별 종목의 거래 정지로 비교일을 이동시키지 않는다.
    let days: Vec<i64> = db
        .query(
            "SELECT day FROM sessions WHERE count>0 AND day BETWEEN $1 AND $2
             ORDER BY day DESC LIMIT 61",
            &[&bounds.oldest, &bounds.latest],
        )?
        .into_iter()
        .map(|row| row.get(0))
        .collect();
    if days.first() != Some(&bounds.latest) {
        return Err(Error::Changed);
    }
    let breadth = db
        .query(
            "SELECT day, market, count(*) FILTER (WHERE delta>0), count(*) FILTER (WHERE delta=0),
         count(*) FILTER (WHERE delta<0), sum(amount)::bigint
         FROM prices WHERE day=ANY($1) AND volume>0
         GROUP BY day, market ORDER BY day, market",
            &[&days],
        )?
        .into_iter()
        .map(|row| Breadth {
            time: row.get(0),
            market: row.get(1),
            up: row.get(2),
            flat: row.get(3),
            down: row.get(4),
            amount: row.get(5),
        })
        .collect();
    // 평균과 고저 범위는 기준일을 뺀 직전 20일이 모두 거래된 경우에만 제공한다.
    let activity = db
        .query(
            "WITH history AS (
           SELECT code, day, close, volume, amount, high, low,
                  day = ANY(($1::bigint[])[2:21]) AS prior
           FROM prices WHERE day=ANY($1) AND volume>0 AND low>0 AND close>0
         )
         SELECT code,
           max(close) FILTER (WHERE day=($1::bigint[])[6]),
           max(close) FILTER (WHERE day=($1::bigint[])[21]),
           max(close) FILTER (WHERE day=($1::bigint[])[61]),
           count(*) FILTER (WHERE prior),
           avg(volume::float8) FILTER (WHERE prior),
           avg(amount::float8) FILTER (WHERE prior),
           max(high) FILTER (WHERE prior), min(low) FILTER (WHERE prior)
         FROM history GROUP BY code HAVING bool_or(day=($1::bigint[])[1])",
            &[&days],
        )?
        .into_iter()
        .map(|row| {
            let complete = row.get::<_, i64>(4) == 20;
            (
                row.get(0),
                Activity {
                    close5: row.get(1),
                    close20: row.get(2),
                    close60: row.get(3),
                    mean_volume: complete.then(|| row.get(5)),
                    mean_amount: complete.then(|| row.get(6)),
                    high20: complete.then(|| row.get(7)),
                    low20: complete.then(|| row.get(8)),
                },
            )
        })
        .collect();
    Ok(Context {
        days,
        breadth,
        activity,
    })
}

#[derive(Serialize)]
pub struct Session {
    time: i64,
    count: i64,
    checked: i64,
}

pub fn sessions(db: &mut Client) -> Result<Vec<Session>> {
    Ok(db
        .query(
            "SELECT day, count, checked FROM sessions ORDER BY day DESC",
            &[],
        )?
        .iter()
        .map(|r| Session {
            time: r.get(0),
            count: r.get(1),
            checked: r.get::<_, i64>(2) * 1000,
        })
        .collect())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn daily_snapshot_preserves_past_codes_and_zero_denominators() {
        let mut db = crate::db::test_client();
        db.batch_execute(
            "INSERT INTO sessions VALUES(1,2,10),(2,1,15),(3,0,20);
          INSERT INTO prices VALUES ('000001',1,'KOSPI','A',100,100,100,100,-3,5,50,1000,10),
          ('000002',1,'KOSPI','B',100,100,100,100,100,1,100,1000,10),
          ('000003',2,'KOSPI','C',100,100,100,100,0,1,100,1000,10);",
        )
        .unwrap();
        let rows = crate::market::on_day(&mut db, 1).unwrap();
        let data = serde_json::to_value(rows).unwrap();
        assert_eq!(data.as_array().unwrap().len(), 2);
        assert_eq!(data[0]["code"], "000001");
        assert_eq!(data[0]["rate"], -2.91);
        assert_eq!(data[1]["capRank"], 1);
        assert!(data[1]["rate"].is_null());
        assert!(matches!(
            crate::market::on_day(&mut db, 3),
            Err(Error::NotFound)
        ));
        let calendar = sessions(&mut db).unwrap();
        assert_eq!(
            (calendar[0].time, calendar[0].count, calendar[0].checked),
            (3, 0, 20000)
        );
    }

    #[test]
    fn same_calendar_excludes_current_day_and_does_not_fill_gaps() {
        let mut db = crate::db::test_client();
        db.batch_execute("INSERT INTO sessions SELECT d,2,1 FROM generate_series(1,65) d;
          INSERT INTO prices SELECT '000001',d,'KOSPI','A',d,d+1,d,d,1,d,d*10,100,2 FROM generate_series(1,65) d;
          INSERT INTO prices SELECT '000002',d,'KOSDAQ','B',d,d+1,d,d,-1,d,d*10,100,2 FROM generate_series(1,65) d WHERE d<>59;
          INSERT INTO prices VALUES('000003',64,'KOSPI','C',0,0,0,10,0,0,0,0,0);").unwrap();
        let result = read(
            &mut db,
            Bounds {
                oldest: 1,
                latest: 64,
            },
        )
        .unwrap();
        assert_eq!(result.days.len(), 61);
        assert_eq!(result.days[0], 64);
        let a = &result.activity["000001"];
        assert_eq!(
            (a.close5, a.close20, a.close60),
            (Some(59), Some(44), Some(4))
        );
        assert_eq!((a.mean_volume, a.mean_amount), (Some(53.5), Some(535.)));
        assert_eq!((a.high20, a.low20), (Some(64), Some(44)));
        let b = &result.activity["000002"];
        assert_eq!((b.close5, b.mean_volume, b.high20), (None, None, None));
        assert!(!result.activity.contains_key("000003"));
        let row = result.breadth.last().unwrap();
        assert_eq!(
            (row.time, row.up, row.flat, row.down, row.amount),
            (64, 1, 0, 0, 640)
        );
        let short = read(
            &mut db,
            Bounds {
                oldest: 60,
                latest: 64,
            },
        )
        .unwrap();
        assert_eq!(short.activity["000001"].close5, None);
        assert!(matches!(
            read(
                &mut db,
                Bounds {
                    oldest: 1,
                    latest: 66
                }
            ),
            Err(Error::Changed)
        ));
    }
}
