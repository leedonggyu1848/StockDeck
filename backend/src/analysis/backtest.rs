use super::{Selection, formula::Expr};
use crate::{
    error::{Error, Result},
    market::Candle,
};
use postgres::Client;
use serde::{Deserialize, Serialize};

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Request {
    selection: Selection,
    cost_percent: f64,
    #[serde(default)]
    preview: bool,
    buy: Expr,
    sell: Expr,
}

#[derive(Serialize, Debug)]
struct Fill {
    time: i64,
    price: f64,
    side: &'static str,
}

#[derive(Serialize)]
struct Performance {
    curve: Vec<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    positions: Option<Vec<usize>>,
    drawdown: f64,
    profit: f64,
}

impl Performance {
    fn preview(&mut self) {
        const WIDTH: usize = 400;
        if self.curve.len() <= 2 * WIDTH {
            return;
        }
        let last = self.curve.len() - 1;
        let mut positions = vec![0];
        let size = (last - 1).div_ceil(WIDTH);
        for (i, chunk) in self.curve[1..last].chunks(size).enumerate() {
            let mut low = 0;
            let mut high = 0;
            for (j, &v) in chunk.iter().enumerate() {
                if v < chunk[low] {
                    low = j
                }
                if v > chunk[high] {
                    high = j
                }
            }
            let start = 1 + i * size;
            positions.push(start + low.min(high));
            if low != high {
                positions.push(start + low.max(high))
            }
        }
        positions.push(last);
        self.curve = positions.iter().map(|&i| self.curve[i]).collect();
        self.positions = Some(positions)
    }
    fn new(curve: Vec<f64>) -> Self {
        let mut peak = 1_f64;
        let mut drawdown = 0_f64;
        for &value in &curve {
            peak = peak.max(value);
            drawdown = drawdown.min((value / peak - 1.) * 100.);
        }
        let profit = (curve.last().copied().unwrap_or(1.) - 1.) * 100.;
        Self {
            positions: None,
            curve,
            drawdown,
            profit,
        }
    }
}

#[derive(Serialize)]
pub struct Report {
    start: i64,
    end: i64,
    active: Performance,
    hold: Performance,
    fills: Vec<Fill>,
}

pub fn run(
    db: &mut Client,
    req: Request,
    cache: &super::Cache,
    cancelled: &dyn Fn() -> bool,
) -> Result<Report> {
    if !(0.0..100.).contains(&req.cost_percent) {
        return Err(Error::BadRequest);
    }
    let bars = req.selection.load(db, cache)?;
    let [from, to] = req.selection.range;
    // 마지막 봉 종가는 평가에만 쓴다. 매매 신호는 체결보다 최소 한 봉 전까지 계산한다.
    if cancelled() {
        return Err(Error::Busy);
    }
    let buy = req.buy.signals(&bars[..to])?;
    if cancelled() {
        return Err(Error::Busy);
    }
    let sell = req.sell.signals(&bars[..to])?;
    if cancelled() {
        return Err(Error::Busy);
    }
    let mut report = simulate(&bars, from, to, &buy, &sell, req.cost_percent / 100.);
    if req.preview {
        report.active.preview();
        report.hold.preview();
    }
    Ok(report)
}

fn simulate(
    bars: &[Candle],
    start: usize,
    end: usize,
    buy: &[bool],
    sell: &[bool],
    fee: f64,
) -> Report {
    let mut cash = 1.;
    let mut units = 0.;
    let mut active = vec![1.];
    let mut hold = vec![1.];
    let mut fills = Vec::new();
    for (i, bar) in bars.iter().enumerate().take(end + 1).skip(start) {
        let open = bar.open;
        if let Some(prev) = i.checked_sub(1) {
            match (buy[prev], sell[prev]) {
                (true, false) if cash > 0. => {
                    units = cash / (open * (1. + fee));
                    cash = 0.;
                    fills.push(Fill {
                        time: bar.time,
                        price: bar.open,
                        side: "buy",
                    });
                }
                (false, true) if units > 0. => {
                    cash = units * open * (1. - fee);
                    units = 0.;
                    fills.push(Fill {
                        time: bar.time,
                        price: bar.open,
                        side: "sell",
                    });
                }
                _ => {}
            }
        }
        active.push(cash + units * bar.close);
        hold.push(bar.close / (bars[start].open * (1. + fee)));
    }
    Report {
        start: bars[start].time,
        end: bars[end].time,
        fills,
        active: Performance::new(active),
        hold: Performance::new(hold),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::analysis::candle;
    #[test]
    fn preview_preserves_extremes_and_performance() {
        let mut curve = vec![1.; 100001];
        curve[401] = 3.;
        curve[405] = 0.75;
        curve[100000] = 1.5;
        let mut result = Performance::new(curve);
        result.preview();
        let indices = result.positions.unwrap();
        assert!(indices.len() <= 802 && indices.contains(&401) && indices.contains(&405));
        assert!(indices.windows(2).all(|p| p[0] < p[1]));
        assert_eq!(indices.last(), Some(&100000));
        assert_eq!(result.drawdown, -75.);
        assert_eq!(result.profit, 50.);
    }
    #[test]
    fn executes_at_next_open_and_skips_conflicting_signals() {
        let bars = [
            candle(1, 250, 250),
            candle(2, 100, 110),
            candle(3, 80, 90),
            candle(4, 120, 99),
        ];
        let buy = [true, true, false];
        let sell = [false, true, true];
        let report = simulate(&bars, 1, 3, &buy, &sell, 0.);
        assert_eq!(report.fills.len(), 2);
        assert_eq!(report.fills[0].price, 100.);
        assert_eq!(report.fills[1].price, 120.);
        assert!((report.active.profit - 20.).abs() < 1e-8);
        assert!((report.active.drawdown - (0.9 / 1.1 - 1.) * 100.).abs() < 1e-8);
        let charged = simulate(&bars, 1, 3, &buy, &sell, 0.01);
        assert!(charged.active.profit < report.active.profit);
        assert!((charged.active.curve[3] - 120. * 0.99 / 101.).abs() < 1e-8);
    }
}
