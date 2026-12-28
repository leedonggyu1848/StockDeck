use crate::{
    data_go_kr::{self, Quote},
    dates::{self, stamp},
    db::{Db, valid_code},
    error::{Error, Result},
    net::Provider,
};
use postgres::Client;
use serde::{Deserialize, Serialize};
use std::{
    collections::HashSet,
    sync::{Arc, RwLock},
};
use time::{Date, Duration};
use tracing::{debug, info, warn};

#[derive(Clone)]
pub struct Market {
    db: Db,
    portal: Provider,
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
    // 처리 중인 기준일은 요청이나 DB 저장이 실패하면 진단을 위해 유지한다.
    date: Option<i64>,
}

#[derive(Serialize)]
pub struct Snapshot {
    pub oldest: Option<i64>,
    pub latest: Option<i64>,
    pub sessions: i64,
    pub bytes: i64,
}

#[derive(Serialize, Clone)]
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
    // KRX 일봉의 등락 기준가. 바로 전 봉의 종가와 다를 수 있다.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub reference: Option<i64>,
}

#[derive(Clone, Copy, Deserialize, PartialEq)]
pub struct Bounds {
    pub oldest: i64,
    pub latest: i64,
}

pub fn snapshot(db: &mut impl postgres::GenericClient) -> Result<Snapshot> {
    let row=db.query_one("SELECT min(day),max(day),count(*),pg_database_size(current_database()) FROM sessions WHERE count>0",&[])?;
    Ok(Snapshot {
        oldest: row.get(0),
        latest: row.get(1),
        sessions: row.get(2),
        bytes: row.get(3),
    })
}

pub fn catalog(db: &mut impl postgres::GenericClient, latest: Option<i64>) -> Result<Vec<Listing>> {
    let rows=db.query("SELECT p.code, name, market, close, close-delta, cap::float8/1e8, volume, amount, shares, p.day,
            m.division,m.rate,
            CASE WHEN p.day=$1 THEN rank() OVER(PARTITION BY market, p.day ORDER BY cap DESC) END,
            CASE WHEN p.day=$1 AND amount>0 THEN rank() OVER(PARTITION BY market, p.day ORDER BY amount DESC) END
         FROM (
           SELECT * FROM prices WHERE day=$1
           UNION ALL
           SELECT prior.* FROM symbols s CROSS JOIN LATERAL
             (SELECT * FROM prices WHERE code=s.code AND day<$1 ORDER BY day DESC LIMIT 1) prior
           WHERE NOT EXISTS(SELECT 1 FROM prices WHERE day=$1 AND code=s.code)
         ) p
         LEFT JOIN krx_listing_info m ON m.code=p.code AND m.day=p.day
         ORDER BY p.day DESC, cap DESC, p.code",&[&latest])?;
    listings(&rows)
}

// 당시 거래된 종목과 명칭을 그대로 보여준다. 과거 일별 공표 등락률은 저장하지
// 않았으므로 가격과 전일 대비로 복원할 수 있을 때만 등락률을 계산한다.
pub fn on_day(db: &mut Client, day: i64) -> Result<Vec<Listing>> {
    if day < 0 {
        return Err(Error::BadRequest);
    }
    let rows=db.query(
        "SELECT code, name, market, close, close-delta, cap::float8/1e8, volume, amount, shares, day,
           NULL::text, CASE WHEN close>delta THEN round(100 * delta::numeric/(close-delta),2)::float8 END,
           rank() OVER(PARTITION BY market ORDER BY cap DESC),
           CASE WHEN amount>0 THEN rank() OVER(PARTITION BY market ORDER BY amount DESC) END
         FROM prices WHERE day=$1 ORDER BY cap DESC, code",&[&day])?;
    if rows.is_empty() {
        return Err(Error::NotFound);
    }
    listings(&rows)
}

fn listings(rows: &[postgres::Row]) -> Result<Vec<Listing>> {
    rows.iter()
        .map(|r| {
            Ok(Listing {
                code: r.try_get(0)?,
                name: r.try_get(1)?,
                market: r.try_get(2)?,
                price: r.try_get(3)?,
                previous: r.try_get(4)?,
                capitalization: r.try_get(5)?,
                volume: r.try_get(6)?,
                amount: r.try_get(7)?,
                shares: r.try_get(8)?,
                time: r.try_get(9)?,
                division: r.try_get(10)?,
                rate: r.try_get(11)?,
                cap_rank: r.try_get(12)?,
                amount_rank: r.try_get(13)?,
            })
        })
        .collect()
}

// 거래정지 때의 0원 시가는 종목 목록에만 남기고 봉·체결 대상에서 제외한다.
pub fn candles(db: &mut Client, code: &str, bounds: Bounds) -> Result<Vec<Candle>> {
    if !valid_code(code) || bounds.oldest > bounds.latest {
        return Err(Error::BadRequest);
    }
    let rows=db.query("SELECT day,open::float8,high::float8,low::float8,close::float8,volume,amount,cap,shares,close-delta
        FROM prices WHERE code=$1 AND day BETWEEN $2 AND $3 AND open>0 AND low>0 AND high>0 AND close>0 AND volume>0 ORDER BY day",
        &[&code,&bounds.oldest,&bounds.latest])?;
    rows.iter()
        .map(|r| {
            Ok(Candle {
                time: r.try_get(0)?,
                open: r.try_get(1)?,
                high: r.try_get(2)?,
                low: r.try_get(3)?,
                close: r.try_get(4)?,
                volume: r.try_get(5)?,
                amount: r.try_get(6)?,
                cap: r.try_get(7)?,
                shares: r.try_get(8)?,
                reference: r.try_get(9)?,
            })
        })
        .collect()
}

// 거래 일봉을 만들 수 없어도 공표된 종가와 등락 기준가는 기간 등락률 중간에 쓰일 수 있다.
// 거래일 양 끝의 가격이나 거래량 평균, 차트용 봉으로 혼동하지 않도록 분리한다.
#[derive(Debug, Serialize, PartialEq)]
pub struct NonBarPrice {
    time: i64,
    close: i64,
    reference: i64,
}

pub fn non_bar_prices(db: &mut Client, code: &str, bounds: Bounds) -> Result<Vec<NonBarPrice>> {
    if !valid_code(code) || bounds.oldest < 0 || bounds.oldest > bounds.latest {
        return Err(Error::BadRequest);
    }
    db.query(
        "SELECT day, close, close-delta FROM prices WHERE code=$1 AND day BETWEEN $2 AND $3
         AND close>0 AND close>delta AND (volume=0 OR low=0 OR open=0 OR high=0) ORDER BY day",
        &[&code, &bounds.oldest, &bounds.latest],
    )?
    .iter()
    .map(|r| {
        Ok(NonBarPrice {
            time: r.try_get(0)?,
            close: r.try_get(1)?,
            reference: r.try_get(2)?,
        })
    })
    .collect()
}

// 순위는 요청한 종목과 같은 거래일·시장의 전체 상장 종목을 기준으로 계산한다.
pub fn capital_ranks(db: &mut Client, code: &str, bounds: Bounds) -> Result<Vec<(i64, i64)>> {
    if !valid_code(code) || bounds.oldest < 0 || bounds.oldest > bounds.latest {
        return Err(Error::BadRequest);
    }
    let rows = db.query(
        "SELECT p.day, 1 + (SELECT count(*) FROM prices q
         WHERE q.day=p.day AND q.market=p.market AND q.cap>p.cap)
         FROM prices p WHERE p.code=$1 AND p.day BETWEEN $2 AND $3 ORDER BY p.day",
        &[&code, &bounds.oldest, &bounds.latest],
    )?;
    rows.iter()
        .map(|r| Ok((r.try_get(0)?, r.try_get(1)?)))
        .collect()
}

fn write_session(db: &mut Client, day: i64, quotes: Vec<Quote>) -> Result<()> {
    let mut tx = db.transaction()?;
    tx.batch_execute("SELECT pg_advisory_xact_lock(829355102)")?;
    let latest: Option<i64> = tx
        .query_one("SELECT max(day) FROM sessions WHERE count>0", &[])?
        .get(0);
    let codes: Vec<_> = quotes.iter().map(|q| q.code.as_str()).collect();
    if !quotes.is_empty() && latest.is_none_or(|d| day >= d) {
        tx.execute("DELETE FROM krx_listing_info", &[])?;
        let divisions: Vec<_> = quotes.iter().map(|q| q.division.as_deref()).collect();
        let rates: Vec<_> = quotes.iter().map(|q| q.rate).collect();
        tx.execute("INSERT INTO krx_listing_info SELECT code,$1,division,rate FROM unnest($2::text[],$3::text[],$4::float8[]) AS x(code,division,rate)",&[&day,&codes,&divisions,&rates])?;
    }
    if tx
        .query_opt("SELECT 1 FROM sessions WHERE day=$1 AND count>0", &[&day])?
        .is_none()
    {
        use postgres::{binary_copy::BinaryCopyInWriter, types::Type};
        let mut types = vec![Type::INT8; 13];
        for i in [0, 2, 3] {
            types[i] = Type::TEXT
        }
        let mut writer =
            BinaryCopyInWriter::new(tx.copy_in("COPY prices FROM STDIN BINARY")?, &types);
        let mut returns = std::collections::BTreeMap::new();
        for q in &quotes {
            writer.write(&[
                &q.code, &day, &q.market, &q.name, &q.open, &q.high, &q.low, &q.close, &q.delta,
                &q.volume, &q.amount, &q.cap, &q.shares,
            ])?;
            if q.close > 0 && q.close > q.delta && q.open > 0 && q.volume > 0 {
                let (sum, n) = returns.entry(q.market).or_insert((0., 0u64));
                *sum += q.delta as f64 / (q.close - q.delta) as f64;
                *n += 1;
            }
        }
        let count = writer.finish()? as i64;
        let mut symbols = Vec::new();
        let mut closes = Vec::new();
        let mut volumes = Vec::new();
        for q in &quotes {
            if q.open > 0 && q.high > 0 && q.low > 0 && q.close > 0 && q.volume > 0 {
                symbols.push(q.code.as_str());
                closes.push(q.close);
                volumes.push(q.volume);
            }
        }
        if !symbols.is_empty() {
            tx.execute(
                "INSERT INTO pattern_days VALUES ($1,$2,$3,$4)",
                &[&day, &symbols, &closes, &volumes],
            )?;
        }
        for (market, (sum, n)) in returns {
            tx.execute(
                "INSERT INTO market_returns VALUES($1,$2,$3)",
                &[&day, &market, &(sum / n as f64)],
            )?;
        }
        tx.execute(
            "INSERT INTO symbols SELECT unnest($1::text[]) ON CONFLICT DO NOTHING",
            &[&codes],
        )?;
        tx.execute("INSERT INTO sessions VALUES($1,$2,$3) ON CONFLICT(day) DO UPDATE SET count=excluded.count,checked=excluded.checked",&[&day,&count,&dates::now_seconds()])?;
    }
    tx.execute(
        "UPDATE revisions SET version=version+1 WHERE kind='krx'",
        &[],
    )?;
    tx.commit()?;
    Ok(())
}

// 최근 날짜의 공표 전 빈 응답은 15분 후 재조회한다. 해당 날짜로부터 일주일 뒤에
// 확인한 빈 응답만 휴장으로 확정해, 오랜만에 재실행해도 미공개 거래일이 누락되지 않게 한다.
fn known_days(db: &mut Client, now: i64) -> Result<HashSet<i64>> {
    let rows = db.query(
        "SELECT day FROM sessions WHERE count>0 OR checked>=$1 OR checked>=day/1000+$2",
        &[&(now - 900), &Duration::days(7).whole_seconds()],
    )?;
    let mut known: HashSet<i64> = rows.iter().map(|r| r.get(0)).collect();
    let missing:Option<i64>=db.query_one("SELECT max(day) FROM sessions WHERE count>0 AND NOT EXISTS(SELECT 1 FROM krx_listing_info)",&[])?.get(0);
    if let Some(day) = missing {
        known.remove(&day);
    }
    Ok(known)
}

fn pending_dates(today: Date, days: u32, known: &HashSet<i64>) -> Vec<Date> {
    // 금융위원회는 다음 영업일에 공표하므로 오늘 시세는 요청하지 않는다.
    (1..days)
        .map(|i| today - Duration::days(i.into()))
        .take_while(|d| *d >= data_go_kr::FIRST_DAY)
        .filter(|d| d.weekday().number_from_monday() <= 5 && !known.contains(&stamp(*d)))
        .collect()
}

impl Market {
    pub fn new(db: Db, portal: Provider, days: u32) -> Self {
        Self {
            db,
            portal,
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

    pub async fn verify(&self) -> Result<crate::market_verify::Report> {
        crate::market_verify::verify(&self.db, &self.portal).await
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
                warn!(error=?e,completed=progress.completed,"data.go.kr sync paused");
                progress.error = Some(match e {
                    Error::MissingKey => {
                        ".env에 공공데이터포털 인증키(DATA_GO_KR_API_KEY)를 설정한 뒤 서버를 다시 실행하세요."
                    }
                    Error::Unauthorized => {
                        "공공데이터포털 인증키와 금융위원회_주식시세정보 활용 승인을 확인하세요."
                    }
                    _ => e.message(),
                });
            } else if progress.stopped {
                info!(completed = progress.completed, "data.go.kr sync stopped")
            } else {
                info!(completed = progress.completed, "data.go.kr sync complete");
            }
        });
        Ok(())
    }

    async fn missing_days(&self, today: Date, days: u32) -> Result<Vec<Date>> {
        let known = self
            .db
            .run(move |db| known_days(db, dates::now_seconds()))
            .await?;
        Ok(pending_dates(today, days, &known))
    }

    async fn import(&self, days: u32) -> Result<()> {
        if !self.portal.configured() {
            return Err(Error::MissingKey);
        }
        let dates = self.missing_days(dates::today(), days).await?;
        self.progress.write().unwrap().total = dates.len();
        info!(pending = dates.len(), days, "data.go.kr sync started");
        for (i, date) in dates.into_iter().enumerate() {
            if self.progress().stopped {
                break;
            }
            self.progress.write().unwrap().date = Some(stamp(date));
            let quotes = data_go_kr::quotes(&self.portal, date)
                .await
                .inspect_err(|error| warn!(%date,?error,"data.go.kr daily quotes failed"))?;
            let count = quotes.len();
            self.db
                .run(move |db| write_session(db, stamp(date), quotes))
                .await?;
            {
                let mut progress = self.progress.write().unwrap();
                progress.completed = i + 1;
                progress.date = None;
            }
            if i % 25 == 0 || i < 3 {
                info!(%date,count,completed=i+1,"data.go.kr daily quotes stored")
            } else {
                debug!(%date,count,"data.go.kr daily quotes stored")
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
        let mut db = crate::db::test_client();
        write_session(&mut db, 1, vec![]).unwrap();
        write_session(&mut db, 2, vec![quote("000001", 123), quote("000002", 0)]).unwrap();
        write_session(&mut db, 2, vec![]).unwrap();
        let status = snapshot(&mut db).unwrap();
        assert!(status.bytes > 0);
        assert_eq!(status.sessions, 1);
        assert_eq!(status.oldest, Some(2));
        let stocks = catalog(&mut db, status.latest).unwrap();
        assert_eq!(stocks.len(), 2);
        assert_eq!(stocks[0].previous, 105);
        assert_eq!(stocks[0].capitalization, 10.);
        let bounds = Bounds {
            oldest: 1,
            latest: 2,
        };
        let bars = candles(&mut db, "000001", bounds).unwrap();
        assert_eq!(bars[0].open, 123.);
        assert_eq!(bars[0].reference, Some(105));
        assert!(candles(&mut db, "000002", bounds).unwrap().is_empty());
        assert!(
            candles(
                &mut db,
                "000001",
                Bounds {
                    oldest: 1,
                    latest: 1
                }
            )
            .unwrap()
            .is_empty()
        );
        assert!(candles(&mut db, "한글", bounds).is_err());
    }
    #[test]
    fn only_supplies_non_bar_prices_with_valid_bases_in_the_selected_period() {
        let mut db = crate::db::test_client();
        let halt = || Quote {
            volume: 0,
            low: 0,
            high: 0,
            ..quote("000001", 0)
        };
        write_session(&mut db, 1, vec![halt()]).unwrap();
        write_session(&mut db, 2, vec![quote("000001", 100)]).unwrap();
        write_session(&mut db, 3, vec![halt(), quote("000002", 112)]).unwrap();
        let mut invalid = halt();
        invalid.delta = invalid.close;
        write_session(&mut db, 4, vec![invalid]).unwrap();
        let bounds = Bounds {
            oldest: 2,
            latest: 4,
        };
        assert_eq!(
            non_bar_prices(&mut db, "000001", bounds).unwrap(),
            vec![NonBarPrice {
                time: 3,
                close: 100,
                reference: 105
            }]
        );
        assert!(
            non_bar_prices(&mut db, "000002", bounds)
                .unwrap()
                .is_empty()
        );
        assert_eq!(candles(&mut db, "000001", bounds).unwrap().len(), 1);
    }
    #[test]
    fn catalog_preserves_only_the_last_quote_at_the_requested_date() {
        let mut db = crate::db::test_client();
        write_session(&mut db, 1, vec![quote("000001", 100), quote("000002", 110)]).unwrap();
        write_session(&mut db, 2, vec![quote("000002", 105)]).unwrap();
        write_session(&mut db, 3, vec![quote("000003", 120)]).unwrap();
        let rows = catalog(&mut db, Some(2)).unwrap();
        assert_eq!(rows.len(), 2);
        assert_eq!((&*rows[0].code, rows[0].time), ("000002", 2));
        assert_eq!((&*rows[1].code, rows[1].time), ("000001", 1));
    }

    #[test]
    fn daily_capital_ranks_keep_ties_and_market_changes_in_bounded_queries() {
        let mut db = crate::db::test_client();
        for day in 1..=4 {
            let mut stock = quote("000001", 100);
            let peer = quote("000002", 100);
            let mut halted = quote("000003", 0);
            let mut other = quote("000004", 100);
            stock.cap = if day == 1 { peer.cap } else { peer.cap - 1 };
            halted.cap += 1;
            other.market = "KOSDAQ";
            if day > 2 {
                stock.market = other.market;
                if day == 4 {
                    stock.cap = other.cap;
                }
            }
            write_session(&mut db, day, vec![stock, peer, halted, other]).unwrap();
        }
        let all = capital_ranks(
            &mut db,
            "000001",
            Bounds {
                oldest: 0,
                latest: i64::MAX,
            },
        )
        .unwrap();
        assert_eq!(all, vec![(1, 2), (2, 3), (3, 2), (4, 1)]);
        let part = capital_ranks(
            &mut db,
            "000001",
            Bounds {
                oldest: 2,
                latest: 3,
            },
        )
        .unwrap();
        assert_eq!(part, all[1..3]);
        assert!(
            capital_ranks(
                &mut db,
                "000001",
                Bounds {
                    oldest: 3,
                    latest: 2
                }
            )
            .is_err()
        );
    }

    #[test]
    fn backfills_only_latest_listing_and_ranks_active_quotes_within_market() {
        let mut db = crate::db::test_client();
        let mut first = quote("000001", 100);
        first.cap = 10;
        let mut second = quote("000002", 110);
        second.amount = 0;
        second.division = Some("벤처기업부".into());
        let mut other = quote("000003", 100);
        other.market = "KOSDAQ";
        write_session(&mut db, 2, vec![first, second, other]).unwrap();
        write_session(&mut db, 1, vec![quote("000002", 110)]).unwrap();
        let rows = catalog(&mut db, Some(2)).unwrap();
        let a = rows.iter().find(|r| r.code == "000001").unwrap();
        let b = rows.iter().find(|r| r.code == "000002").unwrap();
        assert_eq!(a.cap_rank, Some(2));
        assert_eq!(a.amount_rank, Some(1));
        assert_eq!(b.amount_rank, None);
        assert_eq!(b.division.as_deref(), Some("벤처기업부"));
        assert_eq!(b.rate, Some(-4.76));
        db.execute("DELETE FROM krx_listing_info", &[]).unwrap();
        assert_eq!(known_days(&mut db, 10).unwrap(), HashSet::from([1]));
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
        assert!(known_days(&mut db, 10).unwrap().contains(&2));
        assert_eq!(
            candles(
                &mut db,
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
    fn portal_dates_skip_today_weekends_cached_and_unsupported_days() {
        use time::macros::date;
        let known = HashSet::from([stamp(date!(2020 - 01 - 06))]);
        let today = date!(2020 - 01 - 07);
        assert_eq!(
            pending_dates(today, 3650, &known),
            [date!(2020 - 01 - 03), date!(2020 - 01 - 02)]
        );
        assert!(pending_dates(today, 4, &known).is_empty());
    }

    #[test]
    fn an_unpublished_day_is_rechecked_after_a_long_break() {
        let mut db = crate::db::test_client();
        let day = stamp(dates::parse("20250304").unwrap());
        let opened = day / 1000;
        db.execute("INSERT INTO sessions VALUES ($1,0,$2)", &[&day, &opened])
            .unwrap();
        assert!(known_days(&mut db, opened + 10).unwrap().contains(&day));
        let later = opened + Duration::days(12).whole_seconds();
        assert!(!known_days(&mut db, later).unwrap().contains(&day));
        db.execute("UPDATE sessions SET checked=$1", &[&later])
            .unwrap();
        assert!(known_days(&mut db, later + 3600).unwrap().contains(&day));
    }

    #[test]
    fn rolls_back_incomplete_session() {
        let mut db = crate::db::test_client();
        assert!(
            write_session(&mut db, 1, vec![quote("000001", 123), quote("000001", 123)]).is_err()
        );
        assert_eq!(snapshot(&mut db).unwrap().sessions, 0);
        assert!(catalog(&mut db, Some(1)).unwrap().is_empty());
    }
}
