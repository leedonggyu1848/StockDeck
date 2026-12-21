pub mod backtest;
mod formula;
pub mod patterns;

use crate::{
    error::{Error, Result},
    market::{self, Bounds, Candle},
};
use chrono::{DateTime, Datelike};
use rusqlite::Connection;
use serde::Deserialize;

const DAY: i64 = 86_400_000;
#[derive(Clone, Copy, Deserialize, PartialEq)]
pub enum Interval {
    #[serde(rename = "일")]
    Daily,
    #[serde(rename = "주")]
    Weekly,
    #[serde(rename = "월")]
    Monthly,
}

impl Interval {
    // src/market/series.ts와 같이 주봉은 월요일부터, 봉의 시각은 첫 거래일로 기록한다.
    fn bucket(self, time: i64) -> i64 {
        match self {
            Self::Daily => time / DAY,
            Self::Weekly => (time / DAY + 3) / 7,
            Self::Monthly => {
                let date = DateTime::from_timestamp_millis(time).expect("stored KRX date");
                i64::from(date.year()) * 12 + i64::from(date.month0())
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
}

impl Selection {
    fn load(&self, db: &Connection) -> Result<Vec<Candle>> {
        let daily = market::candles(db, &self.code, self.bounds)?;
        let bars = aggregate(daily, self.interval);
        let [start, end] = self.range;
        if start > end || end >= bars.len() {
            return Err(Error::BadRequest);
        }
        Ok(bars)
    }
}

fn aggregate(daily: Vec<Candle>, interval: Interval) -> Vec<Candle> {
    if interval == Interval::Daily {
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
            tail.amount += row.amount;
            tail.cap = row.cap;
            tail.shares = row.shares;
        } else {
            bars.push(row);
            group = Some(key)
        }
    }
    bars
}

#[cfg(test)]
fn candle(time: i64, open: i64, close: i64) -> Candle {
    Candle {
        time,
        open,
        close,
        high: open.max(close),
        low: open.min(close),
        amount: 1000,
        cap: close * 1000,
        shares: 1000,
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
            assert_eq!(
                (
                    bars[0].time,
                    bars[0].open,
                    bars[0].low,
                    bars[0].close,
                    bars[0].volume
                ),
                (fri - DAY, 20, 10, 30, 200)
            )
        }
    }
}
