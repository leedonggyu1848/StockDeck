//! 전 거래일 시총으로 가중한 일별 평균과 같은 표본의 단순 평균. 공식 지수와 별도로 계산한다.
use crate::{
    error::Result,
    market::Bounds,
    market_context::{RecentDays, recent_days},
};
use postgres::GenericClient;
use serde::Serialize;

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Weights {
    days: Vec<i64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    missing_weekday: Option<i64>,
    points: Vec<Point>,
}

#[derive(Clone, Serialize)]
struct Point {
    time: i64,
    market: Option<String>,
    count: i64,
    up: i64,
    down: i64,
    weighted: f64,
    equal: f64,
}

pub fn read(db: &mut impl GenericClient, bounds: Bounds) -> Result<Weights> {
    let RecentDays {
        days,
        missing_weekday,
    } = recent_days(db, bounds, 61)?;
    // 종목별 직전 기록으로 넘어가지 않는다. 이전 거래일의 같은 시장·코드에서만 비중을 가져온다.
    // volume=0은 당일에만 제외하며 기준가가 달라진 종목은 당일 기준가에서 등락률을 구한다.
    const QUERY: &str = "WITH dates AS (
          SELECT day, lag(day) OVER(ORDER BY day) AS prior FROM unnest($1::bigint[]) AS day
        ), eligible AS (
          SELECT q.day, q.market, b.cap::float8 AS cap, 100.0*q.delta::float8/(q.close-q.delta) AS rate
          FROM dates d JOIN prices q ON d.day=q.day
            JOIN prices b ON d.prior=b.day AND b.code=q.code AND b.market=q.market
          WHERE q.day=ANY($1) AND b.day=ANY($1)
            AND q.volume>0 AND q.close>0 AND q.close>q.delta AND b.cap>0
        )
        SELECT day,market,count(*),count(*) FILTER(WHERE rate>0),count(*) FILTER(WHERE rate<0),
               sum(cap*rate)/sum(cap),avg(rate)
        FROM eligible
        GROUP BY GROUPING SETS ((day,market),(day))
        ORDER BY day,market";
    let points = db
        .query(QUERY, &[&days])?
        .into_iter()
        .map(|row| {
            Ok(Point {
                time: row.try_get(0)?,
                market: row.try_get(1)?,
                count: row.try_get(2)?,
                up: row.try_get(3)?,
                down: row.try_get(4)?,
                weighted: row.try_get(5)?,
                equal: row.try_get(6)?,
            })
        })
        .collect::<Result<_>>()?;
    Ok(Weights {
        days,
        missing_weekday,
        points,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::market_context::HistoryCache;

    #[test]
    fn yesterday_caps_and_today_reference_match_the_contributors() {
        let mut db = crate::db::test_client();
        db.batch_execute(
            "INSERT INTO sessions VALUES (1,6,1),(2,7,1);
           INSERT INTO prices VALUES
            ('000001',1,'KOSPI','A',0,0,0,200,0,0,0,80,1),
            ('000002',1,'KOSPI','B',100,100,100,100,0,1,1,10,1),
            ('000003',1,'KOSDAQ','C',100,100,100,100,0,1,1,10,1),
            ('000004',1,'KOSDAQ','D',100,100,100,100,0,1,1,800,1),
            ('000005',1,'KOSPI','E',100,100,100,100,0,1,1,800,1),
            ('000006',1,'KOSPI','F',100,100,100,100,0,1,1,0,1),
            ('000001',2,'KOSPI','NEW',100,100,90,90,-10,1,1,10,1),
            ('000002',2,'KOSPI','B',100,120,100,120,20,1,1,10,1),
            ('000003',2,'KOSDAQ','C',100,120,100,120,20,1,1,80,1),
            ('000004',2,'KOSPI','D',100,120,100,120,20,1,1,800,1),
            ('000005',2,'KOSPI','E',0,0,0,100,10,0,0,800,1),
            ('000006',2,'KOSPI','F',100,120,100,120,20,1,1,80,1),
            ('000007',2,'KOSPI','G',100,120,100,120,20,1,1,80,1);",
        )
        .unwrap();
        let result = read(
            &mut db,
            Bounds {
                oldest: 1,
                latest: 2,
            },
        )
        .unwrap();
        assert_eq!(result.days, [2, 1]);
        assert_eq!(result.points.len(), 3);
        let all = result.points.iter().find(|r| r.market.is_none()).unwrap();
        assert_eq!((all.count, all.up, all.down), (3, 2, 1));
        assert_eq!((all.weighted, all.equal), (-4., 10.));
        let kospi = result
            .points
            .iter()
            .find(|r| r.market.as_deref() == Some("KOSPI"))
            .unwrap();
        assert_eq!((kospi.count, kospi.up, kospi.down), (2, 1, 1));
        assert!((kospi.weighted + 60. / 9.).abs() < 1e-10);
        assert_eq!(kospi.equal, 5.);
        let first = read(
            &mut db,
            Bounds {
                oldest: 2,
                latest: 2,
            },
        )
        .unwrap();
        assert!(first.points.is_empty());
    }

    #[test]
    fn new_data_and_verified_empty_session_rebuild_the_same_period() {
        let mut db = crate::db::test_client();
        let start = crate::dates::stamp(crate::dates::parse("20250106").unwrap());
        let day = |i: i64| start + i * 86_400_000;
        db.execute("INSERT INTO sessions SELECT $1::bigint + i::bigint * 86400000,1,1 FROM generate_series(0,100) i WHERE i%7<5 AND i<>99",&[&start]).unwrap();
        db.batch_execute("INSERT INTO prices SELECT '000001',day,'KOSPI','A',100,100,100,100,0,1,100,100,1 FROM sessions").unwrap();
        let bounds = Bounds {
            oldest: start,
            latest: day(100),
        };
        let cache = HistoryCache::default();
        let get =
            |db: &mut postgres::Client| cache.cached(db, bounds, |tx| read(tx, bounds)).unwrap();
        let earlier = get(&mut db);
        assert!(earlier.points.is_empty());
        assert_eq!(earlier.missing_weekday, Some(day(99)));
        db.execute("INSERT INTO sessions VALUES ($1,0,1)", &[&day(99)])
            .unwrap();
        db.batch_execute("UPDATE revisions SET version=version+1 WHERE kind='krx'")
            .unwrap();
        let later = get(&mut db);
        assert_eq!(later.days.len(), 61);
        assert_eq!(later.missing_weekday, None);
        assert_eq!(later.points.len(), 120);
        assert_eq!(later.points.last().unwrap().time, day(100));
    }
}
