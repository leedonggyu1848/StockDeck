//! 화면에 적용된 마지막 거래일을 고정하고 최근 60거래일과 비교한다.
use crate::{
    error::{Error, Result},
    market::Bounds,
};
use postgres::Client;
use serde::Serialize;
use std::{
    collections::{BTreeMap, VecDeque},
    sync::Mutex,
};

#[derive(Clone, Serialize)]
pub struct Context {
    days: Vec<i64>,
    breadth: Vec<Breadth>,
    activity: BTreeMap<String, Activity>,
}

#[derive(Clone, Serialize)]
struct Breadth {
    time: i64,
    market: String,
    up: i64,
    flat: i64,
    down: i64,
    amount: i64,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct Activity {
    changes: BTreeMap<usize, Option<f64>>,
    rebase: Option<Rebase>,
    close5: Option<i64>,
    close20: Option<i64>,
    close60: Option<i64>,
    mean_volume: Option<f64>,
    mean_amount: Option<f64>,
    trend_20_bps: Option<[i32; 21]>,
    high20: Option<i64>,
    low20: Option<i64>,
}

#[derive(Clone, Serialize)]
struct Rebase {
    time: i64,
    previous: i64,
    base: i64,
}

// 역순 거래일마다 전일 종가와 오늘의 등락 기준가를 대조한다.
// 둘이 다른 날의 비율만 따로 곱하면 일별 (종가 / 기준가)의 누적과 같다.
// 무거래일도 공표된 종가와 기준가가 있으면 사용하되 종목 시세가 누락된 날은 건너뛰지 않는다.
struct Prices {
    dates: Vec<i64>,
    closes: Vec<i64>,
    bases: Vec<i64>,
    traded: Vec<bool>,
}

impl Prices {
    fn change(&self, calendar: &[i64], n: usize) -> Option<f64> {
        if self.dates.get(..=n)? != calendar.get(..=n)? || !self.traded[n] {
            return None;
        }
        let mut correction = 1.;
        for i in 0..n {
            let previous = self.closes[i + 1];
            let base = self.bases[i];
            if previous <= 0 || base <= 0 {
                return None;
            }
            if previous != base {
                correction *= previous as f64 / base as f64;
            }
        }
        let start = self.closes[n] as f64;
        let diff = 100. * (self.closes[0] as f64 * correction - start) / start;
        diff.is_finite()
            .then_some(if diff.abs() < 1e-10 { 0. } else { diff })
    }

    // 작은 추세선은 시간순으로 20거래일 전을 0으로 둔 누적 등락률(0.01%p 단위)이다.
    // 중간에 거래가 없거나 유효한 봉이 없으면 선으로 잇지 않는다. 표시용 반올림은 매 지점마다 한 번만 한다.
    fn trend_20_bps(&self, calendar: &[i64]) -> Option<[i32; 21]> {
        if self.dates.get(..=20)? != calendar.get(..=20)? || !self.traded[..=20].iter().all(|v| *v)
        {
            return None;
        }
        let mut result = [0; 21];
        let mut value = 1.;
        for i in (0..20).rev() {
            let (close, base) = (self.closes[i], self.bases[i]);
            if close <= 0 || base <= 0 {
                return None;
            }
            value *= close as f64 / base as f64;
            let bps = ((value - 1.) * 10000.).round();
            if !bps.is_finite() || bps > i32::MAX as f64 {
                return None;
            }
            result[20 - i] = bps as i32;
        }
        Some(result)
    }

    fn rebase(&self, calendar: &[i64]) -> Option<Rebase> {
        for i in 1..self.dates.len() {
            if self.dates[i] != calendar[i] {
                break;
            }
            let previous = self.closes[i];
            let base = self.bases[i - 1];
            if previous > 0 && base > 0 && previous != base {
                return Some(Rebase {
                    time: self.dates[i - 1],
                    previous,
                    base,
                });
            }
        }
        None
    }
}

// 최근에 본 네 구간만 공유한다. 수집이 진행되면 같은 기준일이라도 비교 자료가 달라질 수 있다.
#[derive(Default)]
pub struct HistoryCache(Mutex<VecDeque<(i64, Bounds, Context)>>);

impl HistoryCache {
    pub fn load(&self, db: &mut Client, bounds: Bounds) -> Result<Context> {
        let version = crate::analysis::revision(db, false)?;
        if let Some((_, _, data)) = self
            .0
            .lock()
            .unwrap()
            .iter()
            .find(|(v, b, _)| *v == version && *b == bounds)
        {
            return Ok(data.clone());
        }
        // 느린 집계 동안 다른 날짜의 조회까지 막지 않는다.
        let data = read(db, bounds)?;
        let mut cache = self.0.lock().unwrap();
        cache.retain(|(v, b, _)| *v != version || *b != bounds);
        cache.push_front((version, bounds, data.clone()));
        cache.truncate(4);
        Ok(data)
    }
}

fn read(db: &mut Client, bounds: Bounds) -> Result<Context> {
    if bounds.oldest < 0 || bounds.oldest > bounds.latest {
        return Err(Error::BadRequest);
    }
    // 시장 추이 60일의 첫날에도 그 직전 20일 거래대금 평균을 계산할 수 있게 한다.
    // 개별 종목의 거래 정지로 비교일을 이동시키지 않는다.
    let days: Vec<i64> = db
        .query(
            "SELECT day FROM sessions WHERE count>0 AND day BETWEEN $1 AND $2
             ORDER BY day DESC LIMIT 80",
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
    // 현재 거래 종목의 이력만 집계한다. 20일 평균과 고저는 기준일을 제외한다.
    let activity_days = &days[..days.len().min(61)];
    let activity = db
        .query(
            "WITH history AS (
           SELECT code, day, close, close-delta AS base, volume, amount, high, low,
                  volume>0 AND low>0 AND close>0 AS traded,
                  day = ANY(($1::bigint[])[2:21]) AS prior
           FROM prices WHERE day=ANY($1)
         )
         SELECT code, array_agg(day ORDER BY day DESC), array_agg(close ORDER BY day DESC),
           array_agg(base ORDER BY day DESC), array_agg(traded ORDER BY day DESC),
           count(*) FILTER (WHERE prior AND traded),
           avg(volume::float8) FILTER (WHERE prior),
           avg(amount::float8) FILTER (WHERE prior),
           max(high) FILTER (WHERE prior), min(low) FILTER (WHERE prior)
         FROM history GROUP BY code HAVING bool_or(day=($1::bigint[])[1] AND traded)",
            &[&activity_days],
        )?
        .into_iter()
        .map(|row| {
            let prices = Prices {
                dates: row.get(1),
                closes: row.get(2),
                bases: row.get(3),
                traded: row.get(4),
            };
            let close_at = |n| {
                let i = prices.dates.iter().position(|t| Some(t) == days.get(n))?;
                prices.traded[i].then_some(prices.closes[i])
            };
            let complete = row.get::<_, i64>(5) == 20;
            let rebase = prices.rebase(&days);
            let consistent = complete && rebase.as_ref().is_none_or(|r| r.time <= days[20]);
            (
                row.get(0),
                Activity {
                    changes: [5, 20, 60]
                        .into_iter()
                        .map(|n| (n, prices.change(&days, n)))
                        .collect(),
                    rebase,
                    close5: close_at(5),
                    close20: close_at(20),
                    close60: close_at(60),
                    mean_volume: consistent.then(|| row.get(6)),
                    mean_amount: complete.then(|| row.get(7)),
                    trend_20_bps: prices.trend_20_bps(&days),
                    high20: consistent.then(|| row.get(8)),
                    low20: consistent.then(|| row.get(9)),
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

#[derive(Clone, Serialize)]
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
    fn recent_history_respects_both_bounds_and_database_revision() {
        let mut db = crate::db::test_client();
        db.batch_execute("INSERT INTO sessions SELECT d,1,1 FROM generate_series(1,5) d;")
            .unwrap();
        let cache = HistoryCache::default();
        let bounds = Bounds {
            oldest: 2,
            latest: 5,
        };
        assert_eq!(cache.load(&mut db, bounds).unwrap().days, [5, 4, 3, 2]);
        db.batch_execute("UPDATE sessions SET count=0 WHERE day=3;")
            .unwrap();
        assert_eq!(cache.load(&mut db, bounds).unwrap().days, [5, 4, 3, 2]);
        assert_eq!(
            cache
                .load(
                    &mut db,
                    Bounds {
                        oldest: 1,
                        ..bounds
                    }
                )
                .unwrap()
                .days,
            [5, 4, 2, 1]
        );
        db.batch_execute("UPDATE revisions SET version=version+1 WHERE kind='krx'")
            .unwrap();
        assert_eq!(cache.load(&mut db, bounds).unwrap().days, [5, 4, 2]);
        for latest in [1, 2, 4, 5] {
            let result = cache.load(&mut db, Bounds { oldest: 1, latest }).unwrap();
            assert_eq!(result.days[0], latest);
        }
        assert_eq!(cache.0.lock().unwrap().len(), 4);
    }

    #[test]
    fn compounds_day_changes_through_a_new_base_and_rejects_missing_prices() {
        let mut db = crate::db::test_client();
        db.batch_execute(
            "INSERT INTO sessions SELECT d,1,1 FROM generate_series(1,61) d;
             INSERT INTO prices
              SELECT '000001', d, 'KOSPI','A', p,p,p,p,CASE WHEN d=55 THEN 100 ELSE 0 END,
              10,11000,100,2 FROM (
                SELECT d, CASE WHEN d<55 THEN 100 ELSE 1100 END AS p
                FROM generate_series(1,61) d
              ) x;",
        )
        .unwrap();
        let bounds = Bounds {
            oldest: 1,
            latest: 61,
        };
        let data = read(&mut db, bounds).unwrap();
        let a = &data.activity["000001"];
        let changed = a.rebase.as_ref().unwrap();
        assert_eq!(
            (changed.time, changed.previous, changed.base),
            (55, 100, 1000)
        );
        assert_eq!(a.changes[&5], Some(0.));
        // 100원에서 1100원으로 바뀌었지만 당일 기준가는 1000원이다.
        assert_eq!(a.changes[&20], Some(10.));
        assert_eq!(a.changes[&60], Some(10.));
        assert_eq!((a.high20, a.low20, a.mean_volume), (None, None, None));
        assert_eq!(a.mean_amount, Some(11000.));
        // 41일을 기준으로 두고 55일에 처음 +10%가 된다.
        let trend = a.trend_20_bps.unwrap();
        assert_eq!(trend[..14], [0; 14]);
        assert_eq!(trend[14..], [1000; 7]);
        assert_eq!(serde_json::to_value(a).unwrap()["trend20Bps"][20], 1000);
        db.batch_execute("DELETE FROM prices WHERE day=45").unwrap();
        let data = read(&mut db, bounds).unwrap();
        let a = &data.activity["000001"];
        assert!(a.trend_20_bps.is_none());
        assert_eq!(a.close20, Some(100));
        assert_eq!(a.changes[&20], None);
        assert_eq!(a.changes[&5], Some(0.));
    }

    #[test]
    fn sparkline_keeps_unrounded_returns_and_rejects_gaps() {
        let dates = (1..=21).rev().collect::<Vec<_>>();
        let mut p = Prices {
            dates: dates.clone(),
            closes: dates.iter().map(|d| 50000 + 2 * d).collect(),
            bases: dates.iter().map(|d| 50000 + 2 * (d - 1)).collect(),
            traded: vec![true; 21],
        };
        let curve = p.trend_20_bps(&dates).unwrap();
        // 일별 0.004%를 반올림해서 더하면 0으로 보인다.
        assert_eq!((curve[0], curve[1], curve[10], curve[20]), (0, 0, 4, 8));
        assert_eq!(
            (p.change(&dates, 20).unwrap() * 100.).round() as i32,
            curve[20]
        );
        assert!(p.trend_20_bps(&dates[..20]).is_none());
        p.traded[5] = false;
        assert!(p.trend_20_bps(&dates).is_none());
        p.traded[5] = true;
        p.bases[4] = 0;
        assert!(p.trend_20_bps(&dates).is_none());
    }

    #[test]
    fn multiple_rebases_and_unchanged_halt_days_are_linked_without_rounding() {
        let dates = vec![6, 5, 4, 3, 2, 1];
        let mut p = Prices {
            dates: dates.clone(),
            closes: vec![110, 100, 100, 500, 500, 100],
            bases: vec![100, 100, 100, 500, 500, 90],
            traded: vec![true, true, true, false, true, true],
        };
        assert_eq!(p.change(&dates, 5), Some(10.));
        assert_eq!(p.rebase(&dates).unwrap().time, 4);
        p.bases[2] = 0;
        assert_eq!(p.change(&dates, 5), None);
    }

    #[test]
    fn twenty_prior_days_support_the_entire_sixty_day_chart() {
        let mut db = crate::db::test_client();
        db.batch_execute(
            "INSERT INTO sessions SELECT d,1,1 FROM generate_series(1,90) d;
             INSERT INTO prices SELECT '000001',d,'KOSPI','A',d,d+1,d,d,
                 CASE WHEN d=29 THEN 2 ELSE 1 END,d,d*10,100,2 FROM generate_series(1,90) d;",
        )
        .unwrap();
        let result = read(
            &mut db,
            Bounds {
                oldest: 1,
                latest: 90,
            },
        )
        .unwrap();
        assert_eq!(result.days.len(), 80);
        assert_eq!(result.days[79], 11);
        assert_eq!(result.breadth.len(), 80);
        assert_eq!(result.breadth[0].amount, 110);
        // 60일보다 앞선 기준가 변경은 종목 비교에 영향을 주지 않는다.
        let stock = &result.activity["000001"];
        assert!(stock.rebase.is_none());
        assert_eq!(stock.changes[&60], Some(200.));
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
        assert_eq!(result.days.len(), 64);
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
