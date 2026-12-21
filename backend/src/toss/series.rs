//! 토스증권은 분봉의 종료 시각과 일봉의 한국 자정을 반환한다.
//! 차트에서는 분봉의 시작 시각과 KST 09시를 사용한다.
use super::{Group, Toss, check_stock};
use crate::{
    api::App,
    dates,
    error::{Error, Result},
    market::{Bounds, Candle},
};
use axum::{
    Json,
    extract::{Path, Query, State},
};
use chrono::{DateTime, Utc};
use postgres::Client;
use serde::Deserialize;
use std::collections::{BTreeMap, HashSet};

const DAY: i64 = 86_400_000;
const MINUTE: i64 = 60_000;
const KST: i64 = 9 * 3_600_000;

#[derive(Clone, Copy, Deserialize)]
pub(super) struct Window {
    oldest: i64,
    latest: i64,
    #[serde(default)]
    minute: bool,
    #[serde(default)]
    adjusted: bool,
    #[serde(default)]
    cached: bool,
}

fn is_index(symbol: &str) -> bool {
    matches!(symbol, "KOSPI" | "KOSDAQ")
}

impl Window {
    fn validate(self, symbol: &str) -> Result<()> {
        if !is_index(symbol) {
            check_stock(symbol)?;
        }
        // 긴 분봉은 클라이언트에서 주 단위로 요청해 진행 상황과 취소를 지원한다.
        if self.latest < self.oldest
            || self.oldest < 0
            || self.latest > dates::stamp(dates::today())
            || self.oldest % DAY != 0
            || self.latest % DAY != 0
            || self.latest - self.oldest
                >= (if !self.minute {
                    3660
                } else if self.cached {
                    28
                } else {
                    7
                }) * DAY
            || (is_index(symbol) && self.adjusted)
        {
            return Err(Error::BadRequest);
        }
        Ok(())
    }

    fn days(&self) -> impl DoubleEndedIterator<Item = i64> {
        (self.oldest / DAY..=self.latest / DAY).map(|d| d * DAY)
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Page {
    candles: Vec<Row>,
    next_before: Option<String>,
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Row {
    timestamp: String,
    open_price: String,
    low_price: String,
    high_price: String,
    close_price: String,
    volume: String,
}

fn timestamp(s: &str) -> Result<i64> {
    DateTime::parse_from_rfc3339(s)
        .map(|d| d.timestamp_millis())
        .map_err(|_| Error::InvalidData)
}

fn session(time: i64) -> i64 {
    (time + KST).div_euclid(DAY) * DAY
}

fn price(value: &str) -> Result<f64> {
    value
        .parse::<f64>()
        .ok()
        .filter(|n| n.is_finite() && *n > 0.)
        .ok_or(Error::InvalidData)
}

impl Row {
    fn decode(self, minute: bool, index: bool, now: i64) -> Result<Option<Candle>> {
        let stamp = timestamp(&self.timestamp)?;
        let volume = self.volume.parse::<i64>().map_err(|_| Error::InvalidData)?;
        if volume < 0 || stamp % MINUTE != 0 {
            return Err(Error::InvalidData);
        }
        // 무체결 채움 봉과 진행 중인 분봉은 체결·분석에 사용하지 않는다.
        if (!index && volume == 0) || (minute && stamp > now) {
            return Ok(None);
        }
        let open = price(&self.open_price)?;
        let high = price(&self.high_price)?;
        let low = price(&self.low_price)?;
        let close = price(&self.close_price)?;
        if low > open.min(close) || high < open.max(close) {
            return Err(Error::InvalidData);
        }
        let time = if minute {
            stamp - MINUTE
        } else {
            session(stamp)
        };
        Ok(Some(Candle {
            time,
            open,
            high,
            low,
            close,
            volume,
            amount: None,
            cap: None,
            shares: None,
        }))
    }
}

impl Toss {
    async fn fetch_series(&self, symbol: &str, window: Window) -> Result<Vec<Candle>> {
        let index = is_index(symbol);
        let (group, path) = if index {
            (Group::Index, format!("market-indicators/{symbol}/candles"))
        } else {
            (Group::Chart, "candles".to_owned())
        };
        let now = Utc::now().timestamp_millis();
        let end = window.latest + DAY - KST - 1;
        let start = window.oldest - KST;
        let mut before = DateTime::from_timestamp_millis(end)
            .ok_or(Error::BadRequest)?
            .to_rfc3339();
        let mut result = BTreeMap::new();
        loop {
            let mut params = vec![
                ("interval", if window.minute { "1m" } else { "1d" }),
                ("count", "200"),
                ("before", before.as_str()),
            ];
            if !index {
                params.push(("symbol", symbol));
                params.push(("adjusted", if window.adjusted { "true" } else { "false" }));
            }
            let data: Page = self.http.get(group, &path, &params).await?;
            if data.candles.is_empty() {
                break;
            }
            let mut earliest = timestamp(&before)?;
            for row in data.candles {
                let at = timestamp(&row.timestamp)?;
                earliest = earliest.min(at);
                if at < start || at > end {
                    continue;
                }
                if let Some(bar) = row.decode(window.minute, index, now)? {
                    result.insert(bar.time, bar);
                }
            }
            if earliest <= start {
                break;
            }
            let Some(next) = data.next_before else {
                break;
            };
            let cursor = timestamp(&next)?;
            if cursor < start {
                break;
            }
            if cursor >= earliest {
                return Err(Error::InvalidData);
            }
            before = next;
        }
        Ok(result.into_values().collect())
    }
}

fn missing(db: &mut Client, symbol: &str, w: Window) -> Result<Vec<Window>> {
    let now = Utc::now().timestamp();
    let today = dates::stamp(dates::today());
    let rows=db.query("SELECT day,updated FROM toss_sessions WHERE symbol=$1 AND minute=$2 AND adjusted=$3 AND day BETWEEN $4 AND $5",&[&symbol,&w.minute,&w.adjusted,&w.oldest,&w.latest])?;
    let mut fresh = HashSet::new();
    for row in rows {
        let (day, updated): (i64, i64) = (row.get(0), row.get(1));
        // 미완성 거래일, 수정계수 재산정, 전날 장 마감 전 캐시를 구분한다.
        let ttl = if day == today || updated * 1000 < day + 12 * 3_600_000 {
            30
        } else if w.adjusted {
            86_400
        } else {
            7 * 86_400
        };
        let new_minute = w.minute && day == today && now / 60 > updated / 60;
        if !new_minute && now - updated < ttl {
            fresh.insert(day);
        }
    }
    let mut gaps: Vec<Window> = Vec::new();
    for day in w.days().filter(|d| !fresh.contains(d)) {
        if let Some(last) = gaps.last_mut()
            && last.latest + DAY == day
        {
            last.latest = day
        } else {
            gaps.push(Window {
                oldest: day,
                latest: day,
                ..w
            })
        }
    }
    Ok(gaps)
}

fn store(db: &mut Client, symbol: &str, w: Window, bars: &[Candle]) -> Result<()> {
    let mut sessions = BTreeMap::<i64, Vec<&Candle>>::new();
    for bar in bars {
        sessions.entry(session(bar.time)).or_default().push(bar);
    }
    let days: Vec<_> = w.days().collect();
    let data = days
        .iter()
        .map(|day| serde_json::to_string(&sessions.remove(day).unwrap_or_default()))
        .collect::<std::result::Result<Vec<_>, _>>()
        .map_err(|_| Error::InvalidData)?;
    let mut tx = db.transaction()?;
    tx.execute("INSERT INTO toss_sessions SELECT $1,$2,$3,day,$4,bars FROM unnest($5::bigint[],$6::text[]) AS x(day,bars)
        ON CONFLICT(symbol,minute,adjusted,day) DO UPDATE SET updated=excluded.updated,bars=excluded.bars",
        &[&symbol,&w.minute,&w.adjusted,&Utc::now().timestamp(),&days,&data])?;
    tx.execute(
        "UPDATE revisions SET version=version+1 WHERE kind='toss'",
        &[],
    )?;
    tx.commit()?;
    Ok(())
}

pub(crate) fn stored_bars(
    db: &mut Client,
    symbol: &str,
    minute: bool,
    adjusted: bool,
    bounds: Bounds,
) -> Result<Vec<Candle>> {
    if !is_index(symbol) {
        check_stock(symbol)?;
    }
    if bounds.oldest < 0
        || bounds.latest < bounds.oldest
        || bounds.latest > dates::stamp(dates::today())
        || (minute && bounds.latest - bounds.oldest >= 3660 * DAY)
        || bounds.oldest % DAY != 0
        || bounds.latest % DAY != 0
    {
        return Err(Error::BadRequest);
    }
    let rows=db.query("SELECT bars FROM toss_sessions WHERE symbol=$1 AND minute=$2 AND adjusted=$3 AND day BETWEEN $4 AND $5 ORDER BY day",
        &[&symbol,&minute,&adjusted,&bounds.oldest,&bounds.latest])?;
    let mut result = Vec::new();
    let mut days = 0;
    for row in rows {
        let text: &str = row.get(0);
        result.extend(serde_json::from_str::<Vec<Candle>>(text).map_err(|_| Error::Storage)?);
        days += 1;
    }
    if days != (bounds.latest - bounds.oldest) / DAY + 1 {
        return Err(Error::Changed);
    }
    Ok(result)
}

// 통합시세의 OHLCV는 그대로 유지한다. 거래대금과 시가총액은 같은 날에
// 공표된 KRX 값만 부가하며 토스증권 캐시나 분봉에 역으로 기록하지 않는다.
fn attach_krx(db: &mut Client, symbol: &str, bars: &mut [Candle]) -> Result<()> {
    let (Some(first), Some(last)) = (bars.first(), bars.last()) else {
        return Ok(());
    };
    let rows=db.query("SELECT day,amount,cap,shares FROM prices WHERE code=$1 AND day BETWEEN $2 AND $3 ORDER BY day",&[&symbol,&first.time,&last.time])?;
    let mut pos = 0;
    for row in rows {
        let day: i64 = row.get(0);
        while pos < bars.len() && bars[pos].time < day {
            pos += 1;
        }
        if let Some(bar) = bars.get_mut(pos).filter(|b| b.time == day) {
            bar.amount = Some(row.get(1));
            bar.cap = Some(row.get(2));
            bar.shares = Some(row.get(3));
        }
    }
    Ok(())
}

pub(super) async fn chart(
    State(app): State<App>,
    Path(symbol): Path<String>,
    Query(window): Query<Window>,
) -> Result<Json<Option<Vec<Candle>>>> {
    window.validate(&symbol)?;
    let toss = app.toss;
    let lock = toss.requests.for_key(&format!(
        "series.{symbol}.{}.{}",
        window.minute, window.adjusted
    ));
    let _guard = lock.lock().await;
    let code = symbol.clone();
    let gaps = toss.db.run(move |db| missing(db, &code, window)).await?;
    if window.cached && !gaps.is_empty() {
        return Ok(Json(None));
    }
    for gap in gaps {
        let data = toss.fetch_series(&symbol, gap).await?;
        let code = symbol.clone();
        let entire = gap.oldest == window.oldest && gap.latest == window.latest;
        let bars = toss
            .db
            .run(move |db| {
                store(db, &code, gap, &data)?;
                let mut bars = data;
                if entire && !window.minute && !is_index(&code) {
                    attach_krx(db, &code, &mut bars)?
                }
                Ok(bars)
            })
            .await?;
        if entire {
            return Ok(Json(Some(bars)));
        }
    }
    toss.db
        .run(move |db| {
            let mut bars = stored_bars(
                db,
                &symbol,
                window.minute,
                window.adjusted,
                Bounds {
                    oldest: window.oldest,
                    latest: window.latest,
                },
            )?;
            if !window.minute && !is_index(&symbol) {
                attach_krx(db, &symbol, &mut bars)?;
            }
            Ok(bars)
        })
        .await
        .map(|bars| Json(Some(bars)))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::analysis::backtest;
    use serde_json::json;

    fn row(at: &str, volume: &str) -> Row {
        serde_json::from_value(json!({"timestamp":at,"volume":volume,"openPrice":"112.5","highPrice":"120.5","lowPrice":"110","closePrice":"120"})).unwrap()
    }

    #[test]
    fn only_attaches_krx_fields_for_matching_dates_and_symbols() {
        let mut db = crate::db::test_client();
        db.batch_execute("INSERT INTO prices VALUES ('005930',1,'KOSPI','테스트',100,105,90,99,-1,12,1200,10000,100),
        ('005930',2,'KOSPI','테스트',100,105,90,99,-1,12,1201,10000,100),
        ('000000',3,'KOSPI','다른종목',100,105,90,99,-1,12,1202,10000,100);").unwrap();
        let mut bars = [1, 3].map(|time| Candle {
            time,
            open: 110.,
            close: 120.,
            low: 100.,
            high: 122.,
            volume: 50,
            amount: None,
            cap: None,
            shares: None,
        });
        attach_krx(&mut db, "005930", &mut bars).unwrap();
        assert_eq!(bars[0].volume, 50);
        assert_eq!(bars[0].close, 120.);
        assert_eq!(bars[0].amount, Some(1200));
        assert_eq!(bars[0].cap, Some(10000));
        assert_eq!(bars[1].amount, None);
    }

    #[test]
    fn local_session_buckets_pre_market_and_rejects_unfilled_bars() {
        let day = dates::stamp(dates::parse("20250602").unwrap());
        let start = "2025-06-02T08:01:00+09:00";
        let pre = row(start, "20").decode(true, false, day).unwrap().unwrap();
        assert_eq!(pre.time, day - 60 * MINUTE);
        assert_eq!(session(pre.time), day);
        assert_eq!(pre.open, 112.5);
        assert!(row(start, "0").decode(true, false, day).unwrap().is_none());
        assert!(row(start, "0").decode(true, true, day).unwrap().is_some());
        assert!(
            row(start, "1")
                .decode(true, false, day - 60 * MINUTE)
                .unwrap()
                .is_none()
        );
        let daily = row("2025-06-02T00:00:00+09:00", "42")
            .decode(false, false, day)
            .unwrap()
            .unwrap();
        assert_eq!(daily.time, day);
        assert!(price("NaN").is_err());
    }

    #[test]
    fn daily_analysis_combines_multiple_request_windows() {
        let mut db = crate::db::test_client();
        let window = Window {
            oldest: 0,
            latest: 3660 * DAY,
            minute: false,
            adjusted: false,
            cached: false,
        };
        assert!(window.validate("005930").is_err());
        let bounds = Bounds {
            oldest: 0,
            latest: window.latest,
        };
        let bar = row("1980-01-09T00:00:00+09:00", "40")
            .decode(false, false, window.latest)
            .unwrap()
            .unwrap();
        store(
            &mut db,
            "005930",
            Window {
                latest: window.latest - DAY,
                ..window
            },
            &[],
        )
        .unwrap();
        store(
            &mut db,
            "005930",
            Window {
                oldest: window.latest,
                ..window
            },
            &[bar],
        )
        .unwrap();
        let bars = stored_bars(&mut db, "005930", false, false, bounds).unwrap();
        assert_eq!(bars.len(), 1);
        assert_eq!(bars[0].time, window.latest);
        assert!(stored_bars(&mut db, "005930", true, false, bounds).is_err());
    }

    #[test]
    fn price_bases_and_days_stay_separate_in_analysis() {
        let mut db = crate::db::test_client();
        let day = dates::stamp(dates::parse("20250602").unwrap());
        let window = Window {
            oldest: day - DAY,
            latest: day,
            minute: true,
            adjusted: true,
            cached: false,
        };
        let bars = ["08:01", "08:05", "08:06"].map(|t| {
            row(&format!("2025-06-02T{t}:00+09:00"), "40")
                .decode(true, false, day)
                .unwrap()
                .unwrap()
        });
        store(&mut db, "005930", window, &bars).unwrap();
        assert!(missing(&mut db, "005930", window).unwrap().is_empty());
        let bounds = Bounds {
            oldest: day - DAY,
            latest: day,
        };
        let request=serde_json::from_value(json!({"selection":{"code":"005930","range":[0,1],"interval":"5분","adjusted":true,"expected":2,
             "bounds":{"oldest":day-DAY,"latest":day}},
            "costPercent":0, "buy":{"kind":"number","value":1},"sell":{"kind":"number","value":0}})).unwrap();
        let report = serde_json::to_value(
            backtest::run(&mut db, request, &Default::default(), &|| false).unwrap(),
        )
        .unwrap();
        assert_eq!(report["end"], day - 55 * MINUTE);
        assert_eq!(report["fills"][0]["price"], 112.5);
        assert!(stored_bars(&mut db, "005930", true, false, bounds).is_err());
        assert!(stored_bars(&mut db, "005930", false, true, bounds).is_err());
        assert!(
            Window {
                oldest: day - 7 * DAY,
                ..window
            }
            .validate("005930")
            .is_err()
        );
        assert!(window.validate("KOSPI").is_err());
    }
}
