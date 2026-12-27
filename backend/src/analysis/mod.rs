pub mod backtest;
mod formula;
pub mod patterns;

use crate::{
    error::{Error, Result},
    market::{self, Bounds, Candle},
};
use postgres::Client;
use serde::Deserialize;

const DAY: i64 = 86_400_000;
#[derive(Clone, Copy, Deserialize, PartialEq)]
pub enum Interval {
    #[serde(rename = "1분")]
    Minute,
    #[serde(rename = "5분")]
    Five,
    #[serde(rename = "15분")]
    Fifteen,
    #[serde(rename = "1시간")]
    Hourly,
    #[serde(rename = "일")]
    Daily,
    #[serde(rename = "주")]
    Weekly,
    #[serde(rename = "월")]
    Monthly,
}

impl Interval {
    fn intraday(self) -> bool {
        matches!(
            self,
            Self::Minute | Self::Five | Self::Fifteen | Self::Hourly
        )
    }
    // src/market/series.ts와 같이 주봉은 월요일부터, 봉의 시각은 첫 거래일로 기록한다.
    fn bucket(self, time: i64) -> i64 {
        match self {
            Self::Minute => time / 60_000,
            Self::Five => time / 300_000,
            Self::Fifteen => time / 900_000,
            Self::Hourly => time / 3_600_000,
            Self::Daily => time / DAY,
            Self::Weekly => (time / DAY + 3) / 7,
            Self::Monthly => {
                let date = crate::dates::from_millis(time).expect("stored KRX date");
                i64::from(date.year()) * 12 + i64::from(u8::from(date.month()) - 1)
            }
        }
    }
}

#[derive(Deserialize)]
pub struct Selection {
    pub code: String,
    pub bounds: Bounds,
    pub interval: Interval,
    pub range: [usize; 2],
    #[serde(default)]
    adjusted: bool,
    #[serde(default)]
    unified: bool,
    #[serde(default)]
    expected: Option<usize>,
    #[serde(default)]
    checksum: Option<u32>,
}

use std::sync::{Arc, Mutex};

#[derive(PartialEq)]
struct SeriesKey(String, Bounds, Interval, bool, bool, i64);
type Loaded = (Arc<Vec<Candle>>, u32);
type Catalog = (i64, Option<i64>, Vec<market::Listing>);
#[derive(Default)]
pub struct Cache {
    series: Mutex<Option<(SeriesKey, Loaded)>>,
    pub catalog: Mutex<Option<Catalog>>,
    pub context: crate::market_context::HistoryCache,
    pub weights: crate::market_context::HistoryCache<crate::market_weights::Weights>,
    pub moves: crate::market_context::HistoryCache<crate::market_moves::Moves>,
    pub calendar: crate::market_calendar::CalendarCache,
    universe: Mutex<Option<patterns::Universe>>,
}

pub fn revision(db: &mut impl postgres::GenericClient, toss: bool) -> Result<i64> {
    let kind = if toss { "toss" } else { "krx" };
    Ok(db
        .query_one("SELECT version FROM revisions WHERE kind=$1", &[&kind])?
        .get(0))
}

impl Selection {
    fn uses_toss(&self) -> bool {
        self.adjusted || self.unified || self.interval.intraday()
    }

    pub fn load(&self, db: &mut Client, cache: &Cache) -> Result<Arc<Vec<Candle>>> {
        let key = SeriesKey(
            self.code.clone(),
            self.bounds,
            self.interval,
            self.adjusted,
            self.uses_toss(),
            revision(db, self.uses_toss())?,
        );
        let hit = cache
            .series
            .lock()
            .unwrap()
            .as_ref()
            .filter(|(k, _)| k == &key)
            .map(|(_, v)| v.clone());
        let (bars, checksum) = if let Some(hit) = hit {
            hit
        } else {
            let source = if self.uses_toss() {
                crate::toss::stored_bars(
                    db,
                    &self.code,
                    self.interval.intraday(),
                    self.adjusted,
                    self.bounds,
                )?
            } else {
                market::candles(db, &self.code, self.bounds)?
            };
            let bars = Arc::new(aggregate(source, self.interval));
            let loaded = (bars.clone(), series_checksum(&bars));
            if bars.len() <= 500_000 {
                *cache.series.lock().unwrap() = Some((key, loaded.clone()))
            }
            loaded
        };
        if self.expected.is_some_and(|n| n != bars.len())
            || self.checksum.is_some_and(|expected| expected != checksum)
        {
            return Err(Error::Changed);
        }
        let [start, end] = self.range;
        if start > end || end >= bars.len() {
            return Err(Error::BadRequest);
        }
        Ok(bars)
    }
}

// 클라이언트가 본 OHLCV가 여전히 같은지 확인하는 변경 감지용 FNV-1a.
fn series_checksum(bars: &[Candle]) -> u32 {
    let mut value = 0x811c9dc5u32;
    for b in bars {
        for n in [
            b.time as f64,
            b.open,
            b.high,
            b.low,
            b.close,
            b.volume as f64,
        ] {
            for byte in n.to_le_bytes() {
                value = (value ^ u32::from(byte)).wrapping_mul(0x01000193);
            }
        }
    }
    value
}

fn aggregate(daily: Vec<Candle>, interval: Interval) -> Vec<Candle> {
    if matches!(interval, Interval::Daily | Interval::Minute) {
        return daily;
    }
    let mut bars: Vec<Candle> = Vec::new();
    let mut group = None;
    for row in daily {
        let key = interval.bucket(row.time);
        if let Some(tail) = bars.last_mut()
            && group == Some(key)
        {
            tail.high = tail.high.max(row.high);
            tail.low = tail.low.min(row.low);
            tail.close = row.close;
            tail.volume += row.volume;
            tail.amount = tail.amount.zip(row.amount).map(|(a, b)| a + b);
            tail.cap = row.cap;
            tail.shares = row.shares;
        } else {
            bars.push(Candle {
                reference: None,
                ..row
            });
            group = Some(key)
        }
    }
    bars
}

#[cfg(test)]
fn candle(time: i64, open: i64, close: i64) -> Candle {
    let (open, close) = (open as f64, close as f64);
    Candle {
        time,
        open,
        close,
        high: open.max(close),
        low: open.min(close),
        amount: Some(1000),
        cap: Some((close * 1000.) as i64),
        shares: Some(1000),
        reference: Some(open as i64),
        volume: 100,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn weekly_and_monthly_bars_use_first_open_and_last_close() {
        let fri = crate::dates::stamp(crate::dates::parse("20250131").unwrap());
        let candles = vec![
            candle(fri - DAY, 20, 10),
            candle(fri, 10, 30),
            candle(fri + 3 * DAY, 30, 40),
        ];
        for period in [Interval::Weekly, Interval::Monthly] {
            let bars = aggregate(candles.clone(), period);
            assert_eq!(bars.len(), 2);
            assert!(bars.iter().all(|bar| bar.reference.is_none()));
            assert_eq!(
                (
                    bars[0].time,
                    bars[0].open,
                    bars[0].low,
                    bars[0].close,
                    bars[0].volume
                ),
                (fri - DAY, 20., 10., 30., 200)
            )
        }
    }
}
