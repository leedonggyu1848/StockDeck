//! 시장 달력과 최근 흐름은 같은 기준으로 거래 종목을 집계한다.
use crate::{
    error::{Error, Result},
    market::Bounds,
};
use postgres::{Client, GenericClient};
use serde::Serialize;
use std::sync::Mutex;

#[derive(Clone, Serialize)]
pub struct Breadth {
    pub time: i64,
    pub market: String,
    pub up: i64,
    pub flat: i64,
    pub down: i64,
    pub amount: i64,
}

// 최신일은 공표 등락률을 사용한다. 과거일은 소수점 둘째 자리 반올림 후의
// 부호만 구한다. 기준가를 모르면 분포에서 제외하고 거래대금에는 반영한다.
pub fn breadth(db: &mut impl GenericClient, bounds: Bounds) -> Result<Vec<Breadth>> {
    if bounds.oldest < 0 || bounds.oldest > bounds.latest {
        return Err(Error::BadRequest);
    }
    db.query(
        "SELECT day, market, count(*) FILTER (WHERE change>0),
                  count(*) FILTER (WHERE change=0), count(*) FILTER (WHERE change<0), sum(amount)::bigint
           FROM (
              SELECT p.day,p.market,p.amount,
                CASE WHEN m.code IS NOT NULL THEN m.rate
                     WHEN p.close<=p.delta THEN NULL
                     WHEN abs(p.delta::float8)*20000<p.close-p.delta THEN 0
                     ELSE p.delta::float8 END AS change
              FROM prices p JOIN sessions s ON s.day=p.day AND s.count>0
              LEFT JOIN krx_listing_info m ON p.day=m.day AND p.code=m.code
              WHERE p.day BETWEEN $1 AND $2 AND p.volume>0
           ) d
           GROUP BY day,market ORDER BY day,market",
        &[&bounds.oldest, &bounds.latest],
    )?
    .into_iter()
    .map(|row| {
        Ok(Breadth {
            time: row.try_get(0)?,
            market: row.try_get(1)?,
            up: row.try_get(2)?,
            flat: row.try_get(3)?,
            down: row.try_get(4)?,
            amount: row.try_get(5)?,
        })
    })
    .collect()
}

// 긴 기간을 한꺼번에 집계한 결과 한 개만 보관한다. 최근 흐름 조회와는 별도다.
#[derive(Default)]
pub struct CalendarCache(Mutex<Option<(i64, Bounds, Vec<Breadth>)>>);

impl CalendarCache {
    pub fn load(&self, db: &mut Client, bounds: Bounds) -> Result<Vec<Breadth>> {
        let mut entry = self.0.lock().unwrap();
        crate::db::read_snapshot(db, |db| {
            let revision = crate::analysis::revision(db, false)?;
            if let Some((version, period, rows)) = &*entry
                && *version == revision
                && *period == bounds
            {
                return Ok(rows.clone());
            }
            let rows = breadth(db, bounds)?;
            *entry = Some((revision, bounds, rows.clone()));
            Ok(rows)
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn calendar_counts_only_trades_and_uses_public_and_rounded_rates() {
        let mut db = crate::db::test_client();
        db.batch_execute(
            "INSERT INTO sessions VALUES (1,5,10),(2,0,20),(3,2,30);
             INSERT INTO prices VALUES
               ('000001',1,'KOSPI','A',100,101,100,101,1,1,101,1,1),
               ('000002',1,'KOSPI','B',100,100,90,90,-10,1,90,1,1),
               ('000003',1,'KOSPI','C',50000,50001,50000,50001,1,1,50001,1,1),
               ('000004',1,'KOSPI','D',0,0,0,90,0,0,0,1,1),
               ('000005',1,'KOSDAQ','E',90,90,90,90,90,1,90,1,1),
               ('000001',3,'KOSPI','A',101,102,101,102,1,1,102,1,1),
               ('000002',3,'KOSPI','B',90,90,90,90,0,1,90,1,1);
             INSERT INTO krx_listing_info VALUES ('000001',3,NULL,0),('000002',3,NULL,NULL);",
        )
        .unwrap();
        let rows = breadth(
            &mut db,
            Bounds {
                oldest: 1,
                latest: 3,
            },
        )
        .unwrap();
        assert_eq!(rows.len(), 3);
        let kospi = &rows[1];
        assert_eq!(kospi.market, "KOSPI");
        assert_eq!(
            (kospi.up, kospi.flat, kospi.down, kospi.amount),
            (1, 1, 1, 50192)
        );
        let other = &rows[0];
        assert_eq!(
            (other.up, other.flat, other.down, other.amount),
            (0, 0, 0, 90)
        );
        let latest = &rows[2];
        assert_eq!(
            (latest.time, latest.up, latest.flat, latest.amount),
            (3, 0, 1, 192)
        );
        assert!(matches!(
            breadth(
                &mut db,
                Bounds {
                    oldest: 3,
                    latest: 2
                }
            ),
            Err(Error::BadRequest)
        ));
    }

    #[test]
    fn calendar_cache_tracks_bounds_and_imports() {
        let mut db = crate::db::test_client();
        let cache = CalendarCache::default();
        let both = Bounds {
            oldest: 1,
            latest: 2,
        };
        assert!(cache.load(&mut db, both).unwrap().is_empty());
        db.batch_execute(
            "INSERT INTO sessions VALUES (1,1,1);
             INSERT INTO prices VALUES ('000001',1,'KOSPI','A',100,101,100,101,1,1,101,1,1);",
        )
        .unwrap();
        assert!(cache.load(&mut db, both).unwrap().is_empty());
        db.batch_execute("UPDATE revisions SET version=version+1 WHERE kind='krx'")
            .unwrap();
        assert_eq!(cache.load(&mut db, both).unwrap().len(), 1);
        assert!(
            cache
                .load(
                    &mut db,
                    Bounds {
                        oldest: 2,
                        latest: 2
                    }
                )
                .unwrap()
                .is_empty()
        );
    }
}
