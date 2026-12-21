use crate::{
    dates::{self, stamp},
    db::{Db, valid_code},
    error::{Error, Result},
    krx::{self, Quote},
    net::Provider,
};
use chrono::{Datelike, Duration, NaiveDate, Utc};
use rusqlite::{Connection, params};
use serde::{Deserialize, Serialize};
use std::{
    collections::HashSet,
    sync::{Arc, RwLock},
};
use tracing::{debug, info, warn};

#[derive(Clone)]
pub struct Market {
    db: Db,
    krx: Provider,
    days: u32,
    progress: Arc<RwLock<Progress>>,
}

#[derive(Default, Copy, Clone, Serialize)]
pub struct Progress {
    pub running: bool,
    stopped: bool,
    days: u32,
    completed: usize,
    total: usize,
    error: Option<&'static str>,
}

#[derive(Serialize)]
pub struct Snapshot {
    pub oldest: Option<i64>,
    pub latest: Option<i64>,
    pub sessions: i64,
    pub bytes: i64,
}

#[derive(Serialize)]
pub struct Listing {
    pub time: i64,
    code: String,
    name: String,
    market: String,
    price: i64,
    previous: i64,
    division: Option<String>,
    rate: Option<f64>,
    #[serde(rename = "capRank")]
    cap_rank: Option<i64>,
    #[serde(rename = "amountRank")]
    amount_rank: Option<i64>,
    capitalization: f64,
    volume: i64,
    amount: i64,
    shares: i64,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct Candle {
    pub time: i64,
    pub open: f64,
    pub high: f64,
    pub low: f64,
    pub close: f64,
    pub volume: i64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub amount: Option<i64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub cap: Option<i64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub shares: Option<i64>,
}

#[derive(Clone, Copy, Deserialize)]
pub struct Bounds {
    pub oldest: i64,
    pub latest: i64,
}

pub fn snapshot(db: &Connection) -> Result<Snapshot> {
    let bytes = db.query_row(
        "SELECT page_count*page_size FROM pragma_page_count,pragma_page_size",
        [],
        |r| r.get(0),
    )?;
    Ok(db.query_row(
        "SELECT min(day),max(day),count(*) FROM sessions WHERE count>0",
        [],
        |r| {
            Ok(Snapshot {
                oldest: r.get(0)?,
                latest: r.get(1)?,
                sessions: r.get(2)?,
                bytes,
            })
        },
    )?)
}

pub fn catalog(db: &Connection, latest: Option<i64>) -> Result<Vec<Listing>> {
    // 날짜별 전 종목을 매번 훑지 않고 (code, day) 기본키에서 다음 종목과 마지막 시세로
    // 건너뛴다. 이전에 저장한 종목이 최신 거래일에 사라져도 작업공간을 다시 열 수 있다.
    let mut stmt = db.prepare(
        "WITH RECURSIVE symbols(code) AS (
             SELECT min(code) FROM prices
             UNION ALL
             SELECT (SELECT min(code) FROM prices WHERE code > symbols.code)
             FROM symbols WHERE code IS NOT NULL
         )
         SELECT p.code, name, market, close, close-delta, cap/1e8, volume, amount, shares, p.day,
            m.division,m.rate,
            CASE WHEN p.day=?1 THEN rank() OVER(PARTITION BY market, p.day ORDER BY cap DESC) END,
            CASE WHEN p.day=?1 AND amount>0 THEN rank() OVER(PARTITION BY market, p.day ORDER BY amount DESC) END
         FROM symbols s JOIN prices p ON p.code=s.code AND p.day=(
             SELECT max(day) FROM prices WHERE code=s.code AND day<=?1
         )
         LEFT JOIN krx_listing_info m ON m.code=p.code AND m.day=p.day
         ORDER BY p.day DESC, cap DESC, p.code",
    )?;
    let rows = stmt.query_map([latest], |r| {
        Ok(Listing {
            code: r.get(0)?,
            name: r.get(1)?,
            market: r.get(2)?,
            price: r.get(3)?,
            previous: r.get(4)?,
            capitalization: r.get(5)?,
            volume: r.get(6)?,
            amount: r.get(7)?,
            shares: r.get(8)?,
            time: r.get(9)?,
            division: r.get(10)?,
            rate: r.get(11)?,
            cap_rank: r.get(12)?,
            amount_rank: r.get(13)?,
        })
    })?;
    Ok(rows.collect::<rusqlite::Result<_>>()?)
}

// 거래정지 때의 0원 시가는 종목 목록에만 남기고 봉·체결 대상에서 제외한다.
pub fn candles(db: &Connection, code: &str, bounds: Bounds) -> Result<Vec<Candle>> {
    if !valid_code(code) || bounds.oldest > bounds.latest {
        return Err(Error::BadRequest);
    }
    let mut stmt = db.prepare_cached(
        "SELECT day, open, high, low, close, volume, amount, cap, shares
         FROM prices WHERE code=? AND day BETWEEN ? AND ?
            AND open>0 AND low>0 AND high>0 AND close>0 AND volume>0
         ORDER BY day",
    )?;
    let rows = stmt.query_map(params![code, bounds.oldest, bounds.latest], |r| {
        Ok(Candle {
            time: r.get(0)?,
            open: r.get(1)?,
            high: r.get(2)?,
            low: r.get(3)?,
            close: r.get(4)?,
            volume: r.get(5)?,
            amount: r.get(6)?,
            cap: r.get(7)?,
            shares: r.get(8)?,
        })
    })?;
    Ok(rows.collect::<rusqlite::Result<_>>()?)
}

fn write_session(db: &mut Connection, day: i64, quotes: Vec<Quote>) -> Result<()> {
    let tx = db.transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)?;
    // 과거 일봉을 채울 때 최근 종목 상태가 이전 날짜로 돌아가지 않도록 한다.
    let latest: Option<i64> =
        tx.query_row("SELECT max(day) FROM sessions WHERE count>0", [], |r| {
            r.get(0)
        })?;
    if !quotes.is_empty() && latest.is_none_or(|d| day >= d) {
        tx.execute("DELETE FROM krx_listing_info", [])?;
        let mut insert =
            tx.prepare("INSERT INTO krx_listing_info(code,day,division,rate) VALUES (?,?,?,?)")?;
        for q in &quotes {
            insert.execute(params![q.code, day, q.division, q.rate])?;
        }
    }
    // 개발 창과 앱 창을 동시에 실행하더라도 먼저 완료된 날짜는 덮어쓰지 않는다.
    if tx.query_row(
        "SELECT EXISTS(SELECT 1 FROM sessions WHERE day=? AND count>0)",
        [day],
        |row| row.get(0),
    )? {
        tx.commit()?;
        return Ok(());
    }
    let count = quotes.len();
    let mut stmt = tx.prepare(
        "INSERT INTO prices
            (code, day, market, name, open, high, low, close, delta, volume, amount, cap, shares)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)",
    )?;
    for q in quotes {
        stmt.execute(params![
            q.code, day, q.market, q.name, q.open, q.high, q.low, q.close, q.delta, q.volume,
            q.amount, q.cap, q.shares
        ])?;
    }
    drop(stmt);
    crate::benchmarks::record_day(&tx, day)?;
    tx.execute(
        "INSERT OR REPLACE INTO sessions(day,count,checked) VALUES(?,?,unixepoch())",
        params![day, count as i64],
    )?;
    tx.commit()?;
    Ok(())
}

// 같은 날의 장 마감 전 빈 응답은 15분 후 재조회한다. 해당 날짜로부터 일주일 뒤에
// 확인한 빈 응답만 휴장으로 확정해, 오랜만에 재실행해도 미공개 거래일이 누락되지 않게 한다.
fn known_days(db: &Connection, now: i64) -> Result<HashSet<i64>> {
    let mut stmt = db.prepare(
        "SELECT day FROM sessions
         WHERE count>0 OR checked>=? OR checked>=day/1000+?",
    )?;
    let rows = stmt.query_map(params![now - 900, Duration::days(7).num_seconds()], |r| {
        r.get(0)
    })?;
    let mut known = rows.collect::<rusqlite::Result<HashSet<_>>>()?;
    // 이전 버전의 DB에는 등락률과 소속부가 없으므로 최근 하루만 한 번 보완한다.
    let missing:Option<i64>=db.query_row(
        "SELECT max(day) FROM sessions WHERE count>0 AND NOT EXISTS(SELECT 1 FROM krx_listing_info)",
        [],|r|r.get(0))?;
    if let Some(day) = missing {
        known.remove(&day);
    }
    Ok(known)
}

impl Market {
    pub fn new(db: Db, krx: Provider, days: u32) -> Self {
        Self {
            db,
            krx,
            days,
            progress: Default::default(),
        }
    }
    pub fn progress(&self) -> Progress {
        *self.progress.read().unwrap()
    }

    pub fn stop(&self) {
        let mut progress = self.progress.write().unwrap();
        if progress.running {
            progress.stopped = true
        }
    }

    pub fn refresh(&self, days: Option<u32>) -> Result<()> {
        let days = days.unwrap_or(self.days);
        if !(7..=3650).contains(&days) {
            return Err(Error::BadRequest);
        }
        let mut state = self.progress.write().unwrap();
        if state.running {
            return Err(Error::Busy);
        }
        *state = Progress {
            running: true,
            days,
            ..Progress::default()
        };
        let task = self.clone();
        tokio::spawn(async move {
            let result = task.import(days).await;
            let mut progress = task.progress.write().unwrap();
            progress.running = false;
            if let Err(e) = result {
                warn!(error=?e,completed=progress.completed,"KRX sync paused");
                progress.error = Some(e.message());
            } else if progress.stopped {
                info!(completed = progress.completed, "KRX sync stopped")
            } else {
                info!(completed = progress.completed, "KRX sync complete");
            }
        });
        Ok(())
    }

    async fn missing_days(&self, today: NaiveDate, days: u32) -> Result<Vec<NaiveDate>> {
        let known = self
            .db
            .run(move |db| known_days(db, Utc::now().timestamp()))
            .await?;
        Ok((0..days)
            .map(|i| today - Duration::days(i.into()))
            .filter(|d| d.weekday().number_from_monday() <= 5 && !known.contains(&stamp(*d)))
            .collect())
    }

    async fn import(&self, days: u32) -> Result<()> {
        if !self.krx.configured() {
            return Err(Error::MissingKey);
        }
        let dates = self.missing_days(dates::today(), days).await?;
        self.progress.write().unwrap().total = dates.len();
        info!(pending = dates.len(), days, "KRX sync started");
        for (i, date) in dates.into_iter().enumerate() {
            if self.progress().stopped {
                break;
            }
            let quotes = krx::quotes(&self.krx, date)
                .await
                .inspect_err(|error| warn!(%date,?error,"KRX daily quotes failed"))?;
            let count = quotes.len();
            self.db
                .run(move |db| write_session(db, stamp(date), quotes))
                .await?;
            self.progress.write().unwrap().completed = i + 1;
            if i % 25 == 0 || i < 3 {
                info!(%date,count,completed=i+1,"KRX daily quotes stored")
            } else {
                debug!(%date,count,"KRX daily quotes stored")
            }
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn quote(code: &str, open: i64) -> Quote {
        Quote {
            code: code.to_owned(),
            name: "종목".to_owned(),
            division: None,
            rate: Some(-4.76),
            market: "KOSPI",
            open,
            high: 130,
            low: 90,
            close: 100,
            volume: 10,
            delta: -5,
            amount: 1000,
            cap: 1_000_000_000,
            shares: 10_000_000,
        }
    }
    #[test]
    fn stores_complete_sessions_and_keeps_halts_out_of_bars() {
        let mut db = Connection::open_in_memory().unwrap();
        db.execute_batch(include_str!("schema.sql")).unwrap();
        write_session(&mut db, 1, vec![]).unwrap();
        write_session(&mut db, 2, vec![quote("000001", 123), quote("000002", 0)]).unwrap();
        write_session(&mut db, 2, vec![]).unwrap();
        let status = snapshot(&db).unwrap();
        assert!(status.bytes > 0);
        assert_eq!(status.sessions, 1);
        assert_eq!(status.oldest, Some(2));
        let stocks = catalog(&db, status.latest).unwrap();
        assert_eq!(stocks.len(), 2);
        assert_eq!(stocks[0].previous, 105);
        assert_eq!(stocks[0].capitalization, 10.);
        let bounds = Bounds {
            oldest: 1,
            latest: 2,
        };
        assert_eq!(candles(&db, "000001", bounds).unwrap()[0].open, 123.);
        assert!(candles(&db, "000002", bounds).unwrap().is_empty());
        assert!(
            candles(
                &db,
                "000001",
                Bounds {
                    oldest: 1,
                    latest: 1
                }
            )
            .unwrap()
            .is_empty()
        );
        assert!(candles(&db, "한글", bounds).is_err());
    }
    #[test]
    fn catalog_preserves_only_the_last_quote_at_the_requested_date() {
        let mut db = Connection::open_in_memory().unwrap();
        db.execute_batch(include_str!("schema.sql")).unwrap();
        write_session(&mut db, 1, vec![quote("000001", 100), quote("000002", 110)]).unwrap();
        write_session(&mut db, 2, vec![quote("000002", 105)]).unwrap();
        write_session(&mut db, 3, vec![quote("000003", 120)]).unwrap();
        let rows = catalog(&db, Some(2)).unwrap();
        assert_eq!(rows.len(), 2);
        assert_eq!((&*rows[0].code, rows[0].time), ("000002", 2));
        assert_eq!((&*rows[1].code, rows[1].time), ("000001", 1));
    }

    #[test]
    fn backfills_only_latest_listing_and_ranks_active_quotes_within_market() {
        let mut db = Connection::open_in_memory().unwrap();
        db.execute_batch(include_str!("schema.sql")).unwrap();
        let mut first = quote("000001", 100);
        first.cap = 10;
        let mut second = quote("000002", 110);
        second.amount = 0;
        second.division = Some("벤처기업부".into());
        let mut other = quote("000003", 100);
        other.market = "KOSDAQ";
        write_session(&mut db, 2, vec![first, second, other]).unwrap();
        write_session(&mut db, 1, vec![quote("000002", 110)]).unwrap();
        let rows = catalog(&db, Some(2)).unwrap();
        let a = rows.iter().find(|r| r.code == "000001").unwrap();
        let b = rows.iter().find(|r| r.code == "000002").unwrap();
        assert_eq!(a.cap_rank, Some(2));
        assert_eq!(a.amount_rank, Some(1));
        assert_eq!(b.amount_rank, None);
        assert_eq!(b.division.as_deref(), Some("벤처기업부"));
        assert_eq!(b.rate, Some(-4.76));
        db.execute("DELETE FROM krx_listing_info", []).unwrap();
        assert_eq!(known_days(&db, 10).unwrap(), HashSet::from([1]));
        write_session(
            &mut db,
            2,
            vec![
                quote("000001", 115),
                quote("000002", 110),
                quote("000003", 100),
            ],
        )
        .unwrap();
        assert!(known_days(&db, 10).unwrap().contains(&2));
        assert_eq!(
            candles(
                &db,
                "000001",
                Bounds {
                    oldest: 2,
                    latest: 2
                }
            )
            .unwrap()[0]
                .open,
            100.
        );
    }

    #[test]
    fn an_unpublished_day_is_rechecked_after_a_long_break() {
        let db = Connection::open_in_memory().unwrap();
        db.execute_batch(include_str!("schema.sql")).unwrap();
        let day = stamp(dates::parse("20250304").unwrap());
        let opened = day / 1000;
        db.execute("INSERT INTO sessions VALUES (?,0,?)", params![day, opened])
            .unwrap();
        assert!(known_days(&db, opened + 10).unwrap().contains(&day));
        let later = opened + Duration::days(12).num_seconds();
        assert!(!known_days(&db, later).unwrap().contains(&day));
        db.execute("UPDATE sessions SET checked=?", [later])
            .unwrap();
        assert!(known_days(&db, later + 3600).unwrap().contains(&day));
    }

    #[test]
    fn rolls_back_incomplete_session() {
        let mut db = Connection::open_in_memory().unwrap();
        db.execute_batch(include_str!("schema.sql")).unwrap();
        assert!(
            write_session(&mut db, 1, vec![quote("000001", 123), quote("000001", 123)]).is_err()
        );
        assert_eq!(snapshot(&db).unwrap().sessions, 0);
        assert!(catalog(&db, Some(1)).unwrap().is_empty());
    }
}
