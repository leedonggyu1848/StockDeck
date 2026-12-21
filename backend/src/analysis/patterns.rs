//! 선택 구간 이전의 종가·거래량 패턴을 조회한다. 최근 조회 범위 하나를 최대 200만 봉까지 재사용한다.
use super::{Interval, Selection};
use crate::{
    error::{Error, Result},
    market::Candle,
};
use postgres::Client;
use serde::{Deserialize, Serialize};

const LIMIT: usize = 30;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Request {
    selection: Selection,
    all: bool,
    horizon: usize,
    volume_weight: f64,
}

#[derive(Serialize)]
struct Point {
    time: i64,
    close: f64,
}
#[derive(Serialize)]
pub struct Match {
    code: String,
    from: usize,
    to: usize,
    price: f64,
    volume: f64,
    score: f64,
    forward: f64,
    total: usize,
    sample: Vec<Point>,
}

struct Reference {
    prices: Vec<f64>,
    volumes: Vec<f64>,
    interval: Interval,
    before: i64,
    horizon: usize,
    weight: f64,
}

#[derive(Clone, Copy)]
struct Bar {
    time: i64,
    close: f64,
    volume: i64,
}
impl From<&Candle> for Bar {
    fn from(b: &Candle) -> Self {
        Self {
            time: b.time,
            close: b.close,
            volume: b.volume,
        }
    }
}

pub(super) struct Universe {
    version: i64,
    bounds: crate::market::Bounds,
    interval: Interval,
    rows: Vec<(String, Vec<Bar>)>,
}

// A circular convolution of length >= history length is alias-free in the valid region.
fn sliding(target: &[f64], data: &[f64], count: usize) -> Vec<f64> {
    use rustfft::{FftPlanner, num_complex::Complex};
    let n = target.len();
    let len = data.len().next_power_of_two();
    let mut a = vec![Complex::new(0., 0.); len];
    let mut b = a.clone();
    for (v, &x) in a.iter_mut().zip(target.iter().rev()) {
        v.re = x
    }
    let center = data.iter().sum::<f64>() / data.len() as f64;
    for (v, &x) in b.iter_mut().zip(data) {
        v.re = x - center
    }
    let mut planner = FftPlanner::new();
    let fft = planner.plan_fft_forward(len);
    fft.process(&mut a);
    fft.process(&mut b);
    for (v, w) in a.iter_mut().zip(b) {
        *v *= w
    }
    planner.plan_fft_inverse(len).process(&mut a);
    let (mut sum, mut squares, mut origin) = (0., 0., 0.);
    let correction = target.iter().sum::<f64>();
    let mut same = 1;
    for i in 1..n {
        same = if data[i] == data[i - 1] { same + 1 } else { 1 }
    }
    (0..count)
        .map(|i| {
            if i % n == 0 {
                origin = data[i];
                sum = 0.;
                squares = 0.;
                for &v in &data[i..i + n] {
                    let x = v - origin;
                    sum += x;
                    squares += x * x;
                }
            } else {
                let x = data[i + n - 1] - origin;
                let y = data[i - 1] - origin;
                sum += x - y;
                squares += x * x - y * y;
            }
            if i > 0 {
                same = if data[i + n - 1] == data[i + n - 2] {
                    same + 1
                } else {
                    1
                }
            }
            if same >= n {
                return 0.;
            }
            let variance = squares - sum * sum / n as f64;
            if variance <= squares * 1e-10 {
                return correlation(target, &data[i..i + n]);
            }
            let dot = a[i + n - 1].re / len as f64 - (origin - center) * correction;
            (dot / variance.sqrt()).clamp(-1., 1.)
        })
        .collect()
}

fn logs(bars: &[Bar]) -> (Vec<f64>, Vec<f64>) {
    bars.iter()
        .map(|b| (b.close.ln(), (b.volume as f64).ln_1p()))
        .unzip()
}

fn standardize(mut values: Vec<f64>) -> Vec<f64> {
    let mean = values.iter().sum::<f64>() / values.len() as f64;
    let mut sum = 0.;
    for x in &mut values {
        *x -= mean;
        sum += *x * *x;
    }
    let norm = sum.sqrt();
    if norm < 1e-12 {
        values.fill(0.)
    } else {
        for x in &mut values {
            *x /= norm
        }
    }
    values
}

fn correlation(target: &[f64], window: &[f64]) -> f64 {
    let (mut sum, mut squares, mut dot) = (0., 0., 0.);
    let origin = window[0];
    for (weight, price) in target.iter().zip(window) {
        let x = price - origin;
        sum += x;
        squares += x * x;
        dot += weight * x;
    }
    let variance = squares - sum * sum / window.len() as f64;
    if variance <= 0. {
        0.
    } else {
        (dot / variance.sqrt()).clamp(-1., 1.)
    }
}

impl Reference {
    fn collect(
        &self,
        code: &str,
        bars: &[Bar],
        best: &mut Vec<Match>,
        cancelled: &dyn Fn() -> bool,
    ) {
        let n = self.prices.len();
        // 주·월봉의 첫 거래일은 종목마다 다르므로 봉의 소속 기간으로 비교한다.
        let past = bars.partition_point(|b| self.interval.bucket(b.time) < self.before);
        if past < n + self.horizon {
            return;
        }
        let (prices, volumes) = logs(&bars[..past]);
        let count = past - n - self.horizon + 1;
        let fast = n * count > 8_000_000 && n >= 128;
        let ps = (fast && self.weight < 1.).then(|| sliding(&self.prices, &prices, count));
        if cancelled() {
            return;
        }
        let vs = (fast && self.weight > 0.).then(|| sliding(&self.volumes, &volumes, count));
        let mut candidates = Vec::new();
        let threshold = best.get(LIMIT - 1).map_or(0., |m| m.score);
        for from in 0..count {
            if from % 1024 == 0 && cancelled() {
                return;
            }
            let p = if self.weight == 1. {
                0.
            } else {
                ps.as_ref().map_or_else(
                    || correlation(&self.prices, &prices[from..from + n]),
                    |v| v[from],
                )
            };
            let v = if self.weight == 0. {
                0.
            } else {
                vs.as_ref().map_or_else(
                    || correlation(&self.volumes, &volumes[from..from + n]),
                    |v| v[from],
                )
            };
            let score = 100. * ((1. - self.weight) * p + self.weight * v);
            if score > threshold {
                candidates.push((score, from, p, v))
            }
        }
        candidates.sort_unstable_by(|a, b| b.0.total_cmp(&a.0).then(a.1.cmp(&b.1)));
        let mut chosen = Vec::new();
        for (score, from, price, volume) in candidates {
            if best.len() >= LIMIT && best[LIMIT - 1].score >= score {
                break;
            }
            let to = from + n - 1;
            if chosen
                .iter()
                .any(|&(start, end)| from <= end && start <= to)
            {
                continue;
            }
            // Report direct scores even when candidate selection used FFT or one weight was zero.
            let price = if fast || self.weight == 1. {
                correlation(&self.prices, &prices[from..=to])
            } else {
                price
            };
            let volume = if fast || self.weight == 0. {
                correlation(&self.volumes, &volumes[from..=to])
            } else {
                volume
            };
            let score = 100. * ((1. - self.weight) * price + self.weight * volume);
            if score <= 0. {
                continue;
            }
            let forward = (bars[to + self.horizon].close / bars[to].close - 1.) * 100.;
            let sample = bars[from..=to]
                .iter()
                .map(|b| Point {
                    time: b.time,
                    close: b.close,
                })
                .collect();
            let hit = Match {
                code: code.to_owned(),
                from,
                to,
                price,
                volume,
                score,
                forward,
                total: bars.len(),
                sample,
            };
            let pos = best.partition_point(|prev| prev.score >= score);
            best.insert(pos, hit);
            best.truncate(LIMIT);
            chosen.push((from, to));
            if chosen.len() == LIMIT {
                break;
            }
        }
    }
}

pub fn run(
    db: &mut Client,
    request: Request,
    cache: &super::Cache,
    cancelled: &dyn Fn() -> bool,
) -> Result<Vec<Match>> {
    let Request {
        selection,
        all,
        horizon,
        volume_weight,
    } = request;
    if !(0.0..=1.).contains(&volume_weight)
        || !(1..=60).contains(&horizon)
        || (all && selection.uses_toss())
    {
        return Err(Error::BadRequest);
    }
    let base: Vec<Bar> = selection.load(db, cache)?.iter().map(Bar::from).collect();
    let [start, end] = selection.range;
    if end - start < 4 {
        return Err(Error::BadRequest);
    }
    let (prices, volumes) = logs(&base[start..=end]);
    let reference = Reference {
        prices: standardize(prices),
        volumes: standardize(volumes),
        before: selection.interval.bucket(base[start].time),
        interval: selection.interval,
        horizon,
        weight: volume_weight,
    };
    let mut best = Vec::new();
    if !all {
        reference.collect(&selection.code, &base, &mut best, cancelled);
        return Ok(best);
    }

    let version = super::revision(db, false)?;
    let bounds = selection.bounds;
    let interval = selection.interval;
    let mut slot = cache.universe.lock().unwrap();
    if let Some(u) = &*slot
        && u.version == version
        && u.bounds == bounds
        && u.interval == interval
    {
        for (code, bars) in &u.rows {
            if cancelled() {
                return Err(Error::Busy);
            }
            reference.collect(code, bars, &mut best, cancelled);
        }
        return Ok(best);
    }
    *slot = None;
    let mut universe = Universe {
        version,
        bounds,
        interval,
        rows: Vec::new(),
    };
    let total: i64 = db
        .query_one(
            "SELECT coalesce(sum(count),0)::bigint FROM sessions WHERE day BETWEEN $1 AND $2",
            &[&bounds.oldest, &bounds.latest],
        )?
        .get(0);
    if total <= 2_000_000 {
        let mut positions = std::collections::HashMap::new();
        for row in db.query(
            "SELECT code FROM prices WHERE day=$1 ORDER BY code COLLATE \"C\"",
            &[&bounds.latest],
        )? {
            let code: String = row.get(0);
            positions.insert(code.clone(), universe.rows.len());
            universe.rows.push((code, Vec::new()));
        }
        use postgres::{fallible_iterator::FallibleIterator, types::ToSql};
        let args: [&(dyn ToSql + Sync); 2] = [&bounds.oldest, &bounds.latest];
        let mut rows=db.query_raw("SELECT day,codes,closes,volumes FROM pattern_days WHERE day BETWEEN $1 AND $2 ORDER BY day",args)?;
        while let Some(row) = rows.next()? {
            if cancelled() {
                return Err(Error::Busy);
            }
            let time = row.get(0);
            let codes: Vec<&str> = row.get(1);
            let closes: Vec<i64> = row.get(2);
            let volumes: Vec<i64> = row.get(3);
            let bucket = interval.bucket(time);
            for ((code, c), volume) in codes.into_iter().zip(closes).zip(volumes) {
                let Some(&index) = positions.get(code) else {
                    continue;
                };
                let bars = &mut universe.rows[index].1;
                let close = c as f64;
                if let Some(last) = bars.last_mut()
                    && interval.bucket(last.time) == bucket
                {
                    last.close = close;
                    last.volume += volume
                } else {
                    bars.push(Bar {
                        time,
                        close,
                        volume,
                    })
                }
            }
        }
        for (code, bars) in &mut universe.rows {
            if cancelled() {
                return Err(Error::Busy);
            }
            bars.shrink_to_fit();
            reference.collect(code, bars, &mut best, cancelled);
        }
        *slot = Some(universe);
        return Ok(best);
    }
    // Stream one symbol at a time for larger ranges.

    use postgres::{fallible_iterator::FallibleIterator, types::ToSql};
    let args: [&(dyn ToSql + Sync); 2] = [&bounds.oldest, &bounds.latest];
    let mut rows=db.query_raw("SELECT p.code,array_agg(p.day ORDER BY p.day),array_agg(p.close ORDER BY p.day),array_agg(p.volume ORDER BY p.day)
      FROM prices p JOIN prices active ON active.code=p.code AND active.day=$2
      WHERE p.day BETWEEN $1 AND $2 AND p.open>0 AND p.low>0 AND p.high>0 AND p.close>0 AND p.volume>0
      GROUP BY p.code ORDER BY p.code COLLATE \"C\"",args)?;
    while let Some(row) = rows.next()? {
        if cancelled() {
            return Err(Error::Busy);
        }
        let code: String = row.get(0);
        let days: Vec<i64> = row.get(1);
        let closes: Vec<i64> = row.get(2);
        let volumes: Vec<i64> = row.get(3);
        let mut bars: Vec<Bar> = Vec::new();
        for ((time, c), volume) in days.into_iter().zip(closes).zip(volumes) {
            let close = c as f64;
            if let Some(last) = bars.last_mut()
                && interval.bucket(last.time) == interval.bucket(time)
            {
                last.close = close;
                last.volume += volume;
            } else {
                bars.push(Bar {
                    time,
                    close,
                    volume,
                })
            }
        }
        reference.collect(&code, &bars, &mut best, cancelled);
    }
    Ok(best)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::analysis::{DAY, candle};

    #[test]
    fn ignores_constant_series_and_recognizes_scaled_shapes() {
        let x = standardize(vec![1., 3., 2.]);
        assert!((correlation(&x, &[2., 6., 4.]) - 1.).abs() < 1e-8);
        assert_eq!(correlation(&x, &[2., 2., 2.]), 0.);
        assert_eq!(correlation(&standardize(vec![1.; 3]), &x), 0.);
    }
    #[test]
    fn excludes_overlaps_and_outcomes_within_or_after_query() {
        let bars: Vec<_> = (1..=40)
            .map(|i| Bar::from(&candle(i * DAY, 1, i)))
            .collect();
        let (p, v) = logs(&bars[20..25]);
        let target = Reference {
            prices: standardize(p),
            volumes: standardize(v),
            interval: Interval::Daily,
            before: 21,
            horizon: 5,
            weight: 0.,
        };
        let mut rows = vec![];
        target.collect("000001", &bars, &mut rows, &|| false);
        assert!(!rows.is_empty());
        for (i, row) in rows.iter().enumerate() {
            assert!(row.to + 5 < 20);
            assert_eq!(row.sample.len(), 5);
            assert!(rows[..i].iter().all(|m| m.to < row.from || m.from > row.to))
        }
    }

    #[test]
    fn fft_agrees_with_direct_windows() {
        let data: Vec<_> = (0..5050).map(|i| (i as f64 * 0.007).sin() + 10.).collect();
        let target = standardize(data[207..508].to_vec());
        let scores = sliding(&target, &data, 4750);
        for (i, window) in data.windows(target.len()).enumerate() {
            assert!((scores[i] - correlation(&target, window)).abs() < 1e-8);
        }
        assert!(
            sliding(&target, &vec![4.; 5050], 4750)
                .iter()
                .all(|v| *v == 0.)
        );
    }
}
