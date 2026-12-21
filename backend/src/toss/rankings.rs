//! 종목별 일별 거래량과 별도로 제공되는 최신 매매대금 순위.
//! 투자자별 시각과 원화 금액을 그대로 두고 순위에 없는 종목의 금액은 추정하지 않는다.
use super::Group;
use crate::{
    api::App,
    db::valid_code,
    error::{Error, Result},
};
use axum::{Json, extract::State};
use serde::{Deserialize, Serialize};

#[derive(Serialize, Deserialize)]
struct Entry {
    rank: u16,
    symbol: String,
    currency: String,
    #[serde(alias = "netBuyAmount", alias = "netSellAmount")]
    amount: String,
}

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Ranking {
    ranked_at: Option<String>,
    net_buy_rankings: Vec<Entry>,
    net_sell_rankings: Vec<Entry>,
}

impl Ranking {
    fn validate(&self) -> Result<()> {
        if let Some(at) = &self.ranked_at {
            chrono::DateTime::parse_from_rfc3339(at).map_err(|_| Error::InvalidData)?;
        }
        for side in [&self.net_buy_rankings, &self.net_sell_rankings] {
            if side.len() > 100 || (self.ranked_at.is_none() && !side.is_empty()) {
                return Err(Error::InvalidData);
            }
            for row in side {
                if row.currency != "KRW"
                    || !valid_code(&row.symbol)
                    || !(1..=100).contains(&row.rank)
                    || !row.amount.parse::<i64>().is_ok_and(|value| value > 0)
                {
                    return Err(Error::InvalidData);
                }
            }
        }
        Ok(())
    }
}

#[derive(Serialize, Deserialize)]
pub(super) struct Rankings {
    individual: Ranking,
    foreigner: Ranking,
    institution: Ranking,
}

pub(super) async fn investors(State(app): State<App>) -> Result<Json<Rankings>> {
    let key = "toss.rankings.investors".to_owned();
    if let Some(data) = app.db.cached(key.clone(), 60).await? {
        return Ok(Json(data));
    }
    let value: Rankings = app
        .toss
        .http
        .get(
            Group::Ranking,
            "rankings/investor-trading",
            &[("count", "100")],
        )
        .await?;
    for rank in [&value.individual, &value.foreigner, &value.institution] {
        rank.validate()?;
    }
    app.db.save(key, &value).await?;
    Ok(Json(value))
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn keeps_buy_and_sell_amounts_separate_and_validates_currency() {
        let mut row: Ranking = serde_json::from_value(json!({
            "rankedAt":"2026-12-21T15:45:00+09:00",
            "netBuyRankings":[{"symbol":"0001A0","currency":"KRW","rank":1,"netBuyAmount":"210000000"}],
            "netSellRankings":[{"symbol":"005930","currency":"KRW","rank":1,"netSellAmount":"340000000"}],
        })).unwrap();
        row.validate().unwrap();
        let saved = serde_json::to_value(&row).unwrap();
        let decoded: Ranking = serde_json::from_value(saved).unwrap();
        assert_eq!(decoded.net_buy_rankings[0].amount, "210000000");
        assert_eq!(decoded.net_sell_rankings[0].amount, "340000000");
        row.net_sell_rankings[0].currency = "USD".into();
        assert!(row.validate().is_err());
        row.net_sell_rankings.clear();
        row.ranked_at = None;
        assert!(row.validate().is_err());
        row.net_buy_rankings.clear();
        assert!(row.validate().is_ok());
    }
}
