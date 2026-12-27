use super::{DAY, Toss, Window, check_stock, load_window};
use crate::{
    api::App,
    dates,
    error::{Error, Result},
    market::Candle,
};
use axum::{Json, extract::State};
use serde::{Deserialize, Serialize};
use std::collections::HashSet;

#[derive(Deserialize)]
pub(in crate::toss) struct DailyBatch {
    codes: Vec<String>,
    adjusted: bool,
    from: i64,
    latest: i64,
    // null은 재귀·누적 계산 때문에 전체 선행 이력이 필요하다는 뜻이다.
    warmup: Option<usize>,
}

#[derive(Serialize)]
#[serde(untagged)]
pub(in crate::toss) enum Outcome {
    Loaded { code: String, bars: Vec<Candle> },
    Failed { code: String, error: &'static str },
}

impl DailyBatch {
    fn window(&self) -> Result<Window> {
        if self.codes.is_empty()
            || self.codes.len() > 12
            || self.from < 0
            || self.from % DAY != 0
            || self.from > self.latest
            || self.latest > dates::stamp(dates::today())
            || self.latest % DAY != 0
            || self.warmup.is_some_and(|n| n > 10000)
        {
            return Err(Error::BadRequest);
        }
        let mut seen = HashSet::new();
        for code in &self.codes {
            check_stock(code)?;
            if !seen.insert(code) {
                return Err(Error::BadRequest);
            }
        }
        // 달력 일수는 첫 요청의 범위를 정하는 데만 쓴다. 실제 선행 봉 수는 응답에서 확인한다.
        let oldest = self.warmup.map_or(0, |count| {
            (self.from - (2 * count as i64 + 14) * DAY).max(0)
        });
        let oldest = if self.latest - oldest >= 3660 * DAY {
            0
        } else {
            oldest
        };
        Ok(Window {
            oldest,
            latest: self.latest,
            minute: false,
            adjusted: self.adjusted,
            cached: false,
            history: oldest == 0,
        })
    }

    async fn read(&self, toss: &Toss, code: &str, window: Window) -> Result<Vec<Candle>> {
        let mut bars = load_window(toss, code.to_owned(), window)
            .await?
            .ok_or(Error::Changed)?;
        if let Some(count) = self.warmup {
            let mut before = bars.partition_point(|b| b.time < self.from);
            if window.oldest > 0 && before < count && before < bars.len() {
                // 장기간 거래정지나 신규 상장으로 준비 봉이 모자라면 캐시를 포함해 앞쪽을 확인한다.
                let earlier = Window {
                    oldest: 0,
                    latest: window.oldest - DAY,
                    history: true,
                    ..window
                };
                let mut history = load_window(toss, code.to_owned(), earlier)
                    .await?
                    .ok_or(Error::Changed)?;
                before += history.len();
                history.append(&mut bars);
                bars = history;
            }
            bars.drain(..before.saturating_sub(count));
        }
        Ok(bars)
    }
}

pub(in crate::toss) async fn daily_batch(
    State(app): State<App>,
    Json(request): Json<DailyBatch>,
) -> Result<Json<Vec<Outcome>>> {
    let window = request.window()?;
    let mut output = Vec::with_capacity(request.codes.len());
    // 기존 잠금·요청 간격을 그대로 사용하고 한 종목의 오류는 해당 행에만 돌려준다.
    for symbol in &request.codes {
        let code = symbol.clone();
        output.push(match request.read(&app.toss, symbol, window).await {
            Ok(bars) => Outcome::Loaded { code, bars },
            Err(e) => Outcome::Failed {
                code,
                error: e.message(),
            },
        });
    }
    Ok(Json(output))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::Db;

    #[tokio::test]
    async fn batch_reads_actual_warmup_across_a_long_suspension_and_reuses_daily_cache() {
        let db = tokio::task::spawn_blocking(Db::test).await.unwrap();
        let mut req = DailyBatch {
            codes: vec!["005930".into()],
            adjusted: true,
            from: 100 * DAY,
            latest: 101 * DAY,
            warmup: None,
        };
        let full = req.window().unwrap();
        db.run(move |db| {
            let bars = [1, 2, 3, 99, 100, 101].map(|d| Candle {
                time: d * DAY,
                open: 1.,
                close: 1.,
                low: 1.,
                high: 1.,
                volume: 1,
                amount: None,
                cap: None,
                shares: None,
                reference: None,
            });
            super::super::store(db, "005930", full, &bars)
        })
        .await
        .unwrap();
        let toss = Toss::new(db, reqwest::Client::new(), None);
        for (warmup, expected) in [
            (None, vec![1, 2, 3, 99, 100, 101]),
            (Some(1), vec![99, 100, 101]),
            (Some(3), vec![2, 3, 99, 100, 101]),
            (Some(10), vec![1, 2, 3, 99, 100, 101]),
        ] {
            req.warmup = warmup;
            let rows = req
                .read(&toss, "005930", req.window().unwrap())
                .await
                .unwrap();
            assert_eq!(
                rows.iter().map(|b| b.time / DAY).collect::<Vec<_>>(),
                expected
            );
        }
        req.codes.push("005930".into());
        assert!(req.window().is_err());
        req.codes = vec!["KOSDAQ".into()];
        assert!(req.window().is_err());
    }
}
