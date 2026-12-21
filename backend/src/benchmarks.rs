//! 공식 지수와 구분되는 일별 동일가중 비교선.
//! 그날 실제 거래된 종목만 대상으로 KRX 전일 대비 수익률의 산술 평균을 누적한다.
use crate::{
    error::{Error, Result},
    market::Bounds,
};
use postgres::Client;
use serde::Serialize;
use std::collections::BTreeMap;

#[derive(Serialize)]
pub struct Point {
    time: i64,
    close: f64,
}
pub type Benchmarks = BTreeMap<String, Vec<Point>>;

pub fn backfill(db: &mut impl postgres::GenericClient) -> Result<()> {
    if db
        .query_opt("SELECT 1 FROM market_returns LIMIT 1", &[])?
        .is_none()
    {
        db.batch_execute("INSERT INTO market_returns SELECT day,market,avg(delta::float8/(close-delta)) FROM prices
        WHERE close>0 AND close>delta AND open>0 AND volume>0 GROUP BY day,market ON CONFLICT DO NOTHING")?;
    }
    Ok(())
}

pub fn calculate(db: &mut Client, bounds: Bounds) -> Result<Benchmarks> {
    if bounds.oldest > bounds.latest {
        return Err(Error::BadRequest);
    }
    let rows=db.query("SELECT market,day,mean_return FROM market_returns WHERE day BETWEEN $1 AND $2 ORDER BY day",&[&bounds.oldest,&bounds.latest])?;
    let mut results = Benchmarks::new();
    for row in rows {
        let series = results.entry(row.get(0)).or_default();
        let daily: f64 = row.get(2);
        append(series, row.get(1), daily);
    }
    Ok(results)
}

fn append(series: &mut Vec<Point>, time: i64, daily: f64) {
    let close = series
        .last()
        .map_or(1000., |prev| prev.close * (1. + daily));
    series.push(Point { time, close });
}

pub fn sector(db: &mut Client, bounds: Bounds, symbols: &[String]) -> Result<Vec<Point>> {
    let rows=db.query("SELECT day, avg(delta::float8/(close-delta)) FROM prices
        WHERE code=ANY($1::text[]) AND day BETWEEN $2 AND $3 AND close>0 AND close>delta AND open>0 AND volume>0
        GROUP BY day ORDER BY day",&[&symbols,&bounds.oldest,&bounds.latest])?;
    let mut result = Vec::new();
    for row in rows {
        append(&mut result, row.get(0), row.get(1));
    }
    Ok(result)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn returns_are_equal_weighted_with_daily_membership() {
        let mut db = crate::db::test_client();
        db.batch_execute(
            "INSERT INTO prices VALUES
        ('000001',1,'KOSPI','A',100,100,100,100,0,1,0,0,0),
        ('000001',2,'KOSPI','A',100,110,100,110,10,1,0,0,0),
        ('000002',2,'KOSPI','B',10,12,10,12,2,1,0,0,0),
        ('000003',2,'KOSPI','C',0,0,0,10,0,0,0,0,0);",
        )
        .unwrap();
        backfill(&mut db).unwrap();
        let lines = calculate(
            &mut db,
            Bounds {
                oldest: 1,
                latest: 2,
            },
        )
        .unwrap();
        assert_eq!(lines["KOSPI"][1].close, 1150.);
        let bounds = Bounds {
            oldest: 1,
            latest: 2,
        };
        let selected = sector(&mut db, bounds, &["000001".into(), "000003".into()]).unwrap();
        assert_eq!(selected.len(), 2);
        assert_eq!(selected[1].close, 1100.);
        assert!(sector(&mut db, bounds, &[]).unwrap().is_empty());
    }
}
