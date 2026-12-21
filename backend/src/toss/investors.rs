//! 종목은 주식 수, 시장은 원화 거래대금을 제공한다. 다른 기준의 자료는
//! 단위를 명시한 별도 응답으로 전달한다.
use super::{
    Group,
    flows::{Page, quantity, stamp},
};
use crate::{
    api::App,
    dates,
    error::{Error, Result},
};
use axum::{
    Json,
    extract::{Path, State},
};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::BTreeMap;

#[derive(Serialize, Deserialize, Copy, Clone, PartialEq)]
#[serde(rename_all = "UPPERCASE")]
enum Unit {
    Shares,
    Krw,
}

#[derive(Serialize, Deserialize)]
struct Trades {
    buy: Option<i64>,
    sell: Option<i64>,
    net: Option<i64>,
}

impl Trades {
    fn read(row: &Value, unit: Unit) -> Result<Self> {
        let (buy, sell, net) = match unit {
            Unit::Shares => (
                quantity(&row["buyVolume"])?,
                quantity(&row["sellVolume"])?,
                quantity(&row["netBuyVolume"])?,
            ),
            Unit::Krw => {
                let buy = quantity(&row["buyAmount"])?;
                let sell = quantity(&row["sellAmount"])?;
                (buy, sell, buy.zip(sell).and_then(|(b, s)| b.checked_sub(s)))
            }
        };
        Ok(Self { buy, sell, net })
    }
}

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Day {
    time: i64,
    updated_at: Option<String>,
    groups: BTreeMap<String, Trades>,
}

#[derive(Serialize, Deserialize)]
pub(super) struct Trading {
    unit: Unit,
    records: Vec<Day>,
}
impl Trading {
    pub(super) fn stock() -> Self {
        Self {
            unit: Unit::Shares,
            records: Vec::new(),
        }
    }

    pub(super) fn append(&mut self, time: i64, row: &Value) -> Result<()> {
        let mut groups = BTreeMap::new();
        for key in ["individual", "foreigner", "institution", "otherCorporation"] {
            groups.insert(key.into(), Trades::read(&row[key], self.unit)?);
        }
        let breakdown = &row["institution"]["breakdown"];
        for key in [
            "financialInvestment",
            "insurance",
            "trust",
            "privateEquityFund",
            "bank",
            "otherFinancialInstitution",
            "pensionFund",
        ] {
            groups.insert(key.into(), Trades::read(&breakdown[key], self.unit)?);
        }
        self.records.push(Day {
            time,
            updated_at: row["updatedAt"].as_str().map(str::to_owned),
            groups,
        });
        Ok(())
    }
    pub(super) fn recent(&mut self) {
        self.records.sort_unstable_by_key(|r| r.time);
        self.records.dedup_by_key(|r| r.time);
        self.records.drain(..self.records.len().saturating_sub(20));
    }
}

pub(super) async fn market(
    State(app): State<App>,
    Path(market): Path<String>,
) -> Result<Json<Trading>> {
    if !matches!(market.as_str(), "KOSPI" | "KOSDAQ") {
        return Err(Error::BadRequest);
    }
    let today = dates::today();
    let key = format!("toss.investors.{market}.{today}");
    if let Some(cached) = app.db.cached(key.clone(), 300).await? {
        return Ok(Json(cached));
    }
    let path = format!("market-indicators/{market}/investor-trading");
    let page: Page = app
        .toss
        .http
        .get(
            Group::Index,
            &path,
            &[
                ("interval", "1d"),
                ("count", "20"),
                ("until", &today.to_string()),
            ],
        )
        .await?;
    let mut result = Trading {
        unit: Unit::Krw,
        records: vec![],
    };
    for item in page.records {
        let time = stamp(item["date"].as_str().ok_or(Error::InvalidData)?)?;
        result.append(time, &item)?;
    }
    result.recent();
    app.db.save(key, &result).await?;
    Ok(Json(result))
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    #[test]
    fn distinguishes_stock_volumes_from_market_amounts_and_retains_unknowns() {
        let mut stock = Trading::stock();
        stock.append(2,&json!({"institution":{"netBuyVolume":"1","breakdown":{"bank":{"netBuyVolume":"-35"}}}})).unwrap();
        let groups = &stock.records[0].groups;
        assert_eq!(groups["bank"].net, Some(-35));
        assert_eq!(groups["individual"].net, None);
        let mut market = Trading {
            unit: Unit::Krw,
            records: vec![],
        };
        market
            .append(
                2,
                &json!({"foreigner":{"buyAmount":"1234000","sellAmount":"1354000"}}),
            )
            .unwrap();
        market.append(1, &json!({})).unwrap();
        market.recent();
        assert_eq!(market.records[0].time, 1);
        assert_eq!(market.records[1].groups["foreigner"].net, Some(-120000));
    }
}
