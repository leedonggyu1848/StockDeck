//! 브라우저가 파싱한 제한된 수식 트리만 계산한다. 외부 코드나 문자열을 실행하지 않는다.
use crate::{
    error::{Error, Result},
    market::Candle,
};
use serde::Deserialize;

type Series = Vec<Option<f64>>;
type Operator = fn(f64, f64) -> f64;
const MAX_NODES: usize = 150;

#[derive(Deserialize)]
#[serde(rename_all = "lowercase", tag = "kind")]
pub enum Expr {
    Number {
        value: f64,
    },
    Field {
        field: Field,
    },
    Op {
        symbol: String,
        left: Box<Expr>,
        right: Box<Expr>,
    },
    Function {
        name: Function,
        input: Box<Expr>,
        period: usize,
    },
}

#[derive(Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Field {
    Open,
    High,
    Low,
    Close,
    Volume,
}

#[derive(Deserialize, Copy, Clone, PartialEq)]
#[serde(rename_all = "UPPERCASE")]
pub enum Function {
    Sma,
    Ma,
    Ema,
    Wma,
    Lag,
    Min,
    Max,
    Abs,
    Rsi,
}

fn operator(symbol: &str) -> Result<Operator> {
    Ok(match symbol {
        "+" => |a, b| a + b,
        "-" => |a, b| a - b,
        "*" => |a, b| a * b,
        "/" => |a, b| a / b,
        ">" => |a, b| f64::from(a > b),
        ">=" => |a, b| f64::from(a >= b),
        "<" => |a, b| f64::from(a < b),
        "<=" => |a, b| f64::from(a <= b),
        "=" => |a, b| f64::from(a == b),
        "!=" => |a, b| f64::from(a != b),
        "AND" => |a, b| f64::from(a != 0. && b != 0.),
        "OR" => |a, b| f64::from(a != 0. || b != 0.),
        _ => return Err(Error::BadRequest),
    })
}

impl Expr {
    pub fn signals(&self, history: &[Candle]) -> Result<Vec<bool>> {
        let mut nodes = 0;
        let values = self.evaluate(history, &mut nodes)?;
        Ok(values
            .into_iter()
            .map(|v| v.is_some_and(|n| n != 0. && n.abs() < 1e18))
            .collect())
    }

    fn evaluate(&self, bars: &[Candle], nodes: &mut usize) -> Result<Series> {
        *nodes += 1;
        if *nodes > MAX_NODES {
            return Err(Error::BadRequest);
        }
        match self {
            Self::Number { value } => Ok(vec![Some(*value); bars.len()]),
            Self::Field { field } => Ok(bars
                .iter()
                .map(|b| {
                    Some(match field {
                        Field::Open => b.open,
                        Field::High => b.high,
                        Field::Low => b.low,
                        Field::Close => b.close,
                        Field::Volume => b.volume as f64,
                    })
                })
                .collect()),
            Self::Op {
                symbol,
                left,
                right,
            } => {
                let op = operator(symbol)?;
                let left = left.evaluate(bars, nodes)?;
                let right = right.evaluate(bars, nodes)?;
                Ok(left
                    .into_iter()
                    .zip(right)
                    .map(|(a, b)| a.zip(b).map(|(x, y)| op(x, y)).filter(|v| v.is_finite()))
                    .collect())
            }
            Self::Function {
                name,
                input,
                period,
            } => {
                if !(1..=250).contains(period)
                    || (*name == Function::Rsi && !matches!(**input, Self::Field { .. }))
                {
                    return Err(Error::BadRequest);
                }
                let values = input.evaluate(bars, nodes)?;
                Ok(apply(*name, values, *period))
            }
        }
    }
}

fn apply(name: Function, values: Series, period: usize) -> Series {
    let n = period as f64;
    match name {
        Function::Rsi => rsi(values, n),
        Function::Abs => values.into_iter().map(|v| v.map(f64::abs)).collect(),
        Function::Lag => (0..values.len())
            .map(|i| i.checked_sub(period).and_then(|j| values[j]))
            .collect(),
        Function::Ema => {
            let (mut sum, mut count, mut average) = (0., 0, 0.);
            values
                .into_iter()
                .map(|v| {
                    let value = v?;
                    if count < period {
                        count += 1;
                        sum += value;
                        if count < period {
                            return None;
                        }
                        average = sum / n;
                    } else {
                        average += 2. / (n + 1.) * (value - average);
                    }
                    Some(average)
                })
                .collect()
        }
        Function::Min | Function::Max => {
            use std::collections::VecDeque;
            let mut queue: VecDeque<(usize, f64)> = VecDeque::with_capacity(period);
            let mut valid = 0;
            values
                .into_iter()
                .enumerate()
                .map(|(i, v)| {
                    let Some(x) = v else {
                        queue.clear();
                        valid = 0;
                        return None;
                    };
                    if queue.front().is_some_and(|(j, _)| *j + period <= i) {
                        queue.pop_front();
                    }
                    while queue.back().is_some_and(|&(_, y)| {
                        if name == Function::Min {
                            y >= x
                        } else {
                            y <= x
                        }
                    }) {
                        queue.pop_back();
                    }
                    queue.push_back((i, x));
                    valid += 1;
                    if valid < period {
                        None
                    } else {
                        Some(queue[0].1)
                    }
                })
                .collect()
        }
        Function::Sma | Function::Ma | Function::Wma => {
            // Keep the same rolling arithmetic and periodic rebase as technical.ts.
            let (mut valid, mut total, mut weighted) = (0, 0., 0.);
            values
                .iter()
                .enumerate()
                .map(|(i, v)| {
                    let Some(x) = *v else {
                        valid = 0;
                        total = 0.;
                        weighted = 0.;
                        return None;
                    };
                    if valid >= period {
                        weighted -= total;
                        total -= values[i - period]?;
                    }
                    total += x;
                    valid += 1;
                    weighted += x * valid.min(period) as f64;
                    if valid < period {
                        return None;
                    }
                    if valid % (4 * period) == 0 {
                        total = 0.;
                        weighted = 0.;
                        for j in 0..period {
                            let y = values[i - j]?;
                            total += y;
                            weighted += y * (period - j) as f64;
                        }
                    }
                    Some(if name == Function::Wma {
                        weighted / (n * (n + 1.) / 2.)
                    } else {
                        total / n
                    })
                })
                .collect()
        }
    }
}

fn rsi(values: Series, n: f64) -> Series {
    let (mut gain, mut loss) = (0., 0.);
    values
        .iter()
        .enumerate()
        .map(|(i, &price)| {
            let movement = price? - values[i.checked_sub(1)?]?;
            let up = movement.max(0.);
            let down = (-movement).max(0.);
            if i <= n as usize {
                gain += up / n;
                loss += down / n;
                if i < n as usize {
                    return None;
                }
            } else {
                gain = (gain * (n - 1.) + up) / n;
                loss = (loss * (n - 1.) + down) / n;
            }
            Some(if gain + loss == 0. {
                50.
            } else {
                100. * gain / (gain + loss)
            })
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn preserves_warmup_and_zero_division() {
        let data = vec![None, Some(2.), Some(4.), Some(8.)];
        assert_eq!(
            apply(Function::Ma, data.clone(), 2),
            vec![None, None, Some(3.), Some(6.)]
        );
        assert_eq!(apply(Function::Wma, data.clone(), 2)[2], Some(10. / 3.));
        assert_eq!(apply(Function::Ema, data.clone(), 2)[2], Some(3.));
        assert_eq!(
            apply(Function::Lag, data, 1),
            vec![None, None, Some(2.), Some(4.)]
        );
        let expr = Expr::Op {
            symbol: "/".to_owned(),
            left: Box::new(Expr::Number { value: 1. }),
            right: Box::new(Expr::Number { value: 0. }),
        };
        assert_eq!(
            expr.signals(&[super::super::candle(1, 1, 1)]).unwrap(),
            vec![false]
        );
        assert!(operator("eval").is_err());
    }
    #[test]
    fn wilder_rsi_requires_a_full_window_of_changes() {
        let values = vec![Some(3.), Some(2.), Some(1.), Some(2.)];
        assert_eq!(rsi(values, 2.), vec![None, None, Some(0.), Some(50.)]);
    }
}
