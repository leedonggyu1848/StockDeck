//! 공식 지수와 구분되는 일별 동일가중 비교선.
//! 그날 실제 거래된 종목만 대상으로 KRX 전일 대비 수익률의 산술 평균을 누적한다.
use crate::{
    error::{Error, Result},
    market::Bounds,
};
use rusqlite::{Connection, params};
use serde::Serialize;
use std::collections::BTreeMap;

#[derive(Serialize)]
pub struct Point {
    time: i64,
    close: f64,
}
pub type Benchmarks = BTreeMap<String, Vec<Point>>;

pub fn record_day(db: &Connection, day: i64) -> Result<()> {
    db.execute(
        "INSERT INTO market_returns
        SELECT day,market,avg(delta*1.0/(close-delta)) FROM prices
        WHERE day=? AND close>0 AND close>delta AND open>0 AND volume>0
        GROUP BY market",
        [day],
    )?;
    Ok(())
}

pub fn backfill(db: &Connection) -> Result<()> {
    let empty: bool = db.query_row("SELECT NOT EXISTS(SELECT 1 FROM market_returns)", [], |r| {
        r.get(0)
    })?;
    if empty {
        db.execute(
            "INSERT OR IGNORE INTO market_returns
            SELECT day,market,avg(delta*1.0/(close-delta)) FROM prices NOT INDEXED
            WHERE close>0 AND close>delta AND open>0 AND volume>0
            GROUP BY day,market",
            [],
        )?;
    }
    Ok(())
}

pub fn calculate(db: &Connection, bounds: Bounds) -> Result<Benchmarks> {
    if bounds.oldest > bounds.latest {
        return Err(Error::BadRequest);
    }
    let mut query = db.prepare(
        "SELECT market,day,mean_return FROM market_returns WHERE day BETWEEN ? AND ? ORDER BY day",
    )?;
    let mut rows = query.query(params![bounds.oldest, bounds.latest])?;
    let mut results = Benchmarks::new();
    while let Some(row) = rows.next()? {
        let series = results.entry(row.get(0)?).or_default();
        let daily: f64 = row.get(2)?;
        let close = series
            .last()
            .map_or(1000., |yesterday| yesterday.close * (1. + daily));
        series.push(Point {
            time: row.get(1)?,
            close,
        });
    }
    Ok(results)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn returns_are_equal_weighted_with_daily_membership() {
        let db = Connection::open_in_memory().unwrap();
        db.execute_batch(include_str!("schema.sql")).unwrap();
        db.execute_batch(
            "INSERT INTO prices VALUES
        ('000001',1,'KOSPI','A',100,100,100,100,0,1,0,0,0),
        ('000001',2,'KOSPI','A',100,110,100,110,10,1,0,0,0),
        ('000002',2,'KOSPI','B',10,12,10,12,2,1,0,0,0),
        ('000003',2,'KOSPI','C',0,0,0,10,0,0,0,0,0);",
        )
        .unwrap();
        backfill(&db).unwrap();
        let lines = calculate(
            &db,
            Bounds {
                oldest: 1,
                latest: 2,
            },
        )
        .unwrap();
        assert_eq!(lines["KOSPI"][1].close, 1150.);
    }
}
