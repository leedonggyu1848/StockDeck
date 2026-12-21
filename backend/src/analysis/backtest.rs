use super::{Selection, formula::Expr};
use crate::{
    error::{Error, Result},
    market::Candle,
};
use rusqlite::Connection;
use serde::{Deserialize, Serialize};

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Request {
    selection: Selection,
    cost_percent: f64,
    buy: Expr,
    sell: Expr,
}

#[derive(Serialize, Debug)]
struct Fill {
    time: i64,
    price: i64,
    side: &'static str,
}

#[derive(Serialize)]
struct Performance {
    curve: Vec<f64>,
    drawdown: f64,
    profit: f64,
}

impl Performance {
    fn new(curve: Vec<f64>) -> Self {
        let mut peak = 1_f64;
        let mut drawdown = 0_f64;
        for &value in &curve {
            peak = peak.max(value);
            drawdown = drawdown.min((value / peak - 1.) * 100.);
        }
        let profit = (curve.last().copied().unwrap_or(1.) - 1.) * 100.;
        Self {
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

pub fn run(db: &Connection, req: Request) -> Result<Report> {
    if !(0.0..100.).contains(&req.cost_percent) {
        return Err(Error::BadRequest);
    }
    let bars = req.selection.load(db)?;
    let [from, to] = req.selection.range;
    // 마지막 봉 종가는 평가에만 쓴다. 매매 신호는 체결보다 최소 한 봉 전까지 계산한다.
    let buy = req.buy.signals(&bars[..to])?;
    let sell = req.sell.signals(&bars[..to])?;
    Ok(simulate(
        &bars,
        from,
        to,
        &buy,
        &sell,
        req.cost_percent / 100.,
    ))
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
        let open = bar.open as f64;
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
        active.push(cash + units * bar.close as f64);
        hold.push(bar.close as f64 / (bars[start].open as f64 * (1. + fee)));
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
        assert_eq!(report.fills[0].price, 100);
        assert_eq!(report.fills[1].price, 120);
        assert!((report.active.profit - 20.).abs() < 1e-8);
        assert!((report.active.drawdown - (0.9 / 1.1 - 1.) * 100.).abs() < 1e-8);
        let charged = simulate(&bars, 1, 3, &buy, &sell, 0.01);
        assert!(charged.active.profit < report.active.profit);
        assert!((charged.active.curve[3] - 120. * 0.99 / 101.).abs() < 1e-8);
    }
}
