//! 선택 구간 이전의 종가·거래량 패턴을 조회한다. 종목 하나의 이력과 상위 결과만 메모리에 유지한다.
use super::{Interval, Selection, aggregate};
use crate::{
    error::{Error, Result},
    market::{self, Candle},
};
use rusqlite::Connection;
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

fn logs(bars: &[Candle]) -> (Vec<f64>, Vec<f64>) {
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
    fn collect(&self, code: &str, bars: &[Candle], best: &mut Vec<Match>) {
        let n = self.prices.len();
        // 주·월봉의 첫 거래일은 종목마다 다르므로 봉의 소속 기간으로 비교한다.
        let past = bars.partition_point(|b| self.interval.bucket(b.time) < self.before);
        if past < n + self.horizon {
            return;
        }
        let (prices, volumes) = logs(&bars[..past]);
        let mut candidates = Vec::new();
        for from in 0..=past - n - self.horizon {
            let p = correlation(&self.prices, &prices[from..from + n]);
            let v = correlation(&self.volumes, &volumes[from..from + n]);
            let score = 100. * ((1. - self.weight) * p + self.weight * v);
            if score > 0. {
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

pub fn run(db: &Connection, request: Request) -> Result<Vec<Match>> {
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
    let base = selection.load(db)?;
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
        reference.collect(&selection.code, &base, &mut best);
        return Ok(best);
    }

    // 현재 목록에서 다시 열 수 있는 종목만 검색한다.
    let mut query = db.prepare("SELECT code FROM prices WHERE day=? ORDER BY code")?;
    let mut rows = query.query([selection.bounds.latest])?;
    while let Some(row) = rows.next()? {
        let code: String = row.get(0)?;
        let bars = aggregate(
            market::candles(db, &code, selection.bounds)?,
            selection.interval,
        );
        reference.collect(&code, &bars, &mut best);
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
        let bars: Vec<_> = (1..=40).map(|i| candle(i * DAY, 1, i)).collect();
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
        target.collect("000001", &bars, &mut rows);
        assert!(!rows.is_empty());
        for (i, row) in rows.iter().enumerate() {
            assert!(row.to + 5 < 20);
            assert_eq!(row.sample.len(), 5);
            assert!(rows[..i].iter().all(|m| m.to < row.from || m.from > row.to))
        }
    }
}
