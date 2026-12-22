//! 종목별 순매수는 주 단위다. 당일 잠정치와 다음 날 발표하는 잔고를
//! 구분하기 위해 없는 항목은 0으로 대체하지 않는다.
use super::{Group, Toss, check_stock, investors::Trading};
use crate::{
    api::App,
    dates,
    error::{Error, Result},
    market::Bounds,
};
use axum::{
    Json,
    extract::{Path, Query, State},
};
use chrono::{DateTime, NaiveDate};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::{BTreeMap, HashSet};
use tracing::warn;

const DAY: i64 = 86_400_000;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Kind {
    Investor,
    Program,
    Short,
    Credit,
    Lending,
}

impl Kind {
    const ALL: [Self; 5] = [
        Self::Investor,
        Self::Program,
        Self::Short,
        Self::Credit,
        Self::Lending,
    ];

    fn key(self) -> &'static str {
        match self {
            Self::Investor => "investor",
            Self::Program => "program",
            Self::Short => "short",
            Self::Credit => "credit",
            Self::Lending => "lending",
        }
    }

    fn selected(query: Option<&str>) -> Result<Vec<Self>> {
        let Some(keys) = query else {
            return Ok(Self::ALL.to_vec());
        };
        let mut remaining: HashSet<_> = keys.split(',').collect();
        // 요청 순서와 관계없이 경고와 오류를 같은 순서로 처리한다.
        let selected = Self::ALL
            .into_iter()
            .filter(|kind| remaining.remove(kind.key()))
            .collect();
        if !remaining.is_empty() {
            return Err(Error::BadRequest);
        }
        Ok(selected)
    }

    fn path(self) -> &'static str {
        match self {
            Self::Investor => "investor-trading",
            Self::Program => "program-trades",
            Self::Short => "short-selling",
            Self::Credit => "credit-trades",
            Self::Lending => "securities-lending",
        }
    }
    fn label(self) -> &'static str {
        match self {
            Self::Investor => "투자자별 매매",
            Self::Program => "프로그램",
            Self::Short => "공매도",
            Self::Credit => "신용",
            Self::Lending => "대차",
        }
    }
}

#[derive(Default, Serialize)]
#[serde(rename_all = "camelCase")]
struct Flow {
    time: i64,
    foreign: Option<i64>,
    retail: Option<i64>,
    institute: Option<i64>,
    pension: Option<i64>,
    fund: Option<i64>,
    other: Option<i64>,
    foreign_rate: Option<f64>,
    foreign_quantity: Option<i64>,
    program: Option<i64>,
    short_volume: Option<i64>,
    short_ratio: Option<f64>,
    short_amount: Option<f64>,
    short_amount_ratio: Option<f64>,
    credit: Option<i64>,
    credit_rate: Option<f64>,
    stock_loan: Option<i64>,
    loan: Option<f64>,
    loan_quantity: Option<i64>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct History {
    records: Vec<Flow>,
    investors: Trading,
    warnings: Vec<String>,
    failed_kinds: Vec<&'static str>,
}

pub(super) fn quantity(v: &Value) -> Result<Option<i64>> {
    if v.is_null() {
        return Ok(None);
    }
    v.as_str()
        .and_then(|s| s.parse().ok())
        .map(Some)
        .ok_or(Error::InvalidData)
}
fn percent(v: &Value) -> Result<Option<f64>> {
    if v.is_null() {
        return Ok(None);
    }
    v.as_str()
        .and_then(|s| s.parse::<f64>().ok())
        .filter(|n| n.is_finite() && *n >= 0.)
        .map(|ratio| Some(ratio * 100.))
        .ok_or(Error::InvalidData)
}

impl Flow {
    fn add(&mut self, kind: Kind, v: &Value) -> Result<()> {
        let net = |value: &Value| quantity(&value["netBuyVolume"]);
        match kind {
            Kind::Investor => {
                self.foreign = net(&v["foreigner"])?;
                self.retail = net(&v["individual"])?;
                let institution = &v["institution"];
                self.institute = net(institution)?;
                let details = &institution["breakdown"];
                self.pension = net(&details["pensionFund"])?;
                self.fund = net(&details["trust"])?;
                if let (Some(i), Some(p), Some(f)) = (self.institute, self.pension, self.fund) {
                    self.other = Some(
                        i.checked_sub(p)
                            .and_then(|n| n.checked_sub(f))
                            .ok_or(Error::InvalidData)?,
                    );
                }
                self.foreign_rate = percent(&v["foreignerHolding"]["holdingRate"])?;
                self.foreign_quantity = quantity(&v["foreignerHolding"]["holdingQuantity"])?;
            }
            Kind::Program => {
                self.program = net(&v["arbitrage"])?
                    .zip(net(&v["nonArbitrage"])?)
                    .and_then(|(a, b)| a.checked_add(b));
            }
            Kind::Short => {
                self.short_volume = quantity(&v["shortSellingVolume"])?;
                self.short_ratio = percent(&v["shortSellingVolumeRate"])?;
                self.short_amount = quantity(&v["shortSellingAmount"])?.map(|n| n as f64 / 1e8);
                self.short_amount_ratio = percent(&v["shortSellingAmountRate"])?;
            }
            Kind::Credit => {
                self.credit = quantity(&v["marginLoan"]["balanceQuantity"])?;
                self.credit_rate = percent(&v["marginLoan"]["balanceRate"])?;
                self.stock_loan = quantity(&v["stockLoan"]["balanceQuantity"])?;
            }
            Kind::Lending => {
                self.loan = quantity(&v["balanceAmount"])?.map(|won| won as f64 / 1e8);
                self.loan_quantity = quantity(&v["balanceQuantity"])?;
            }
        }
        Ok(())
    }
}

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct Page {
    pub(super) records: Vec<Value>,
    next_until: Option<String>,
}

pub(super) fn stamp(s: &str) -> Result<i64> {
    s.parse::<NaiveDate>()
        .map(dates::stamp)
        .map_err(|_| Error::InvalidData)
}

impl Toss {
    async fn trend(&self, code: &str, kind: Kind, bounds: Bounds) -> Result<Vec<(i64, Value)>> {
        let path = format!("stocks/{code}/{}", kind.path());
        let mut until = DateTime::from_timestamp_millis(bounds.latest)
            .ok_or(Error::BadRequest)?
            .date_naive()
            .to_string();
        let mut items = Vec::new();
        loop {
            let key = format!("toss.trend.{code}.{}.{until}", kind.path());
            let end = stamp(&until)?;
            let ttl = if end >= dates::stamp(dates::today()) - 3 * DAY {
                300
            } else {
                86_400
            };
            let lock = self.requests.for_key(&key);
            let _guard = lock.lock().await;
            let page: Page = if let Some(cached) = self.db.cached(key.clone(), ttl).await? {
                cached
            } else {
                let page: Page = self
                    .http
                    .get(Group::Trends, &path, &[("until", &until), ("count", "100")])
                    .await?;
                self.db.save(key, &page).await?;
                page
            };
            if page.records.is_empty() {
                break;
            }
            let mut first = end;
            for record in page.records {
                let time = stamp(record["date"].as_str().ok_or(Error::InvalidData)?)?;
                first = first.min(time);
                if (bounds.oldest..=bounds.latest).contains(&time) {
                    items.push((time, record));
                }
            }
            let Some(next) = page.next_until else {
                break;
            };
            let next_time = stamp(&next)?;
            if next_time < bounds.oldest || first <= bounds.oldest {
                break;
            }
            if next_time >= first {
                return Err(Error::InvalidData);
            }
            until = next;
        }
        Ok(items)
    }
}

#[derive(Deserialize)]
pub(super) struct FlowQuery {
    oldest: i64,
    latest: i64,
    kinds: Option<String>,
}

pub(super) async fn history(
    State(app): State<App>,
    Path(code): Path<String>,
    Query(query): Query<FlowQuery>,
) -> Result<Json<History>> {
    check_stock(&code)?;
    let bounds = Bounds {
        oldest: query.oldest,
        latest: query.latest,
    };
    if bounds.oldest < 0
        || bounds.latest < bounds.oldest
        || bounds.latest > dates::stamp(dates::today())
        || bounds.oldest % DAY != 0
        || bounds.latest % DAY != 0
        || bounds.latest - bounds.oldest >= 3660 * DAY
    {
        return Err(Error::BadRequest);
    }
    let selected = Kind::selected(query.kinds.as_deref())?;
    let requests = selected
        .iter()
        .map(|&kind| app.toss.trend(&code, kind, bounds));
    let results = futures_util::future::join_all(requests).await;
    let mut rows = BTreeMap::new();
    let mut investors = Trading::stock();
    let mut warnings = vec![];
    let mut failed_kinds = vec![];
    let mut failure = None;
    for (kind, data) in selected.into_iter().zip(results) {
        match data {
            Ok(records) => {
                for (time, value) in records {
                    let row = rows.entry(time).or_insert_with(|| Flow {
                        time,
                        ..Default::default()
                    });
                    row.add(kind, &value)?;
                    if matches!(kind, Kind::Investor) && time >= bounds.latest - 60 * DAY {
                        investors.append(time, &value)?;
                    }
                }
            }
            Err(error) => {
                warn!(?kind, ?error, "Toss trading trend unavailable");
                warnings.push(format!("{} · {}", kind.label(), error.message()));
                failed_kinds.push(kind.key());
                failure = Some(error);
            }
        }
    }
    if rows.is_empty()
        && let Some(error) = failure
    {
        return Err(error);
    }
    investors.recent();
    Ok(Json(History {
        investors,
        records: rows.into_values().collect(),
        warnings,
        failed_kinds,
    }))
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    #[test]
    fn selects_known_kinds_once_in_stable_order() {
        assert_eq!(Kind::selected(None).unwrap(), Kind::ALL);
        assert_eq!(
            Kind::selected(Some("lending,short,short")).unwrap(),
            [Kind::Short, Kind::Lending]
        );
        for key in ["", "other", "investor,", "credit,unknown"] {
            assert!(Kind::selected(Some(key)).is_err());
        }
    }

    #[test]
    fn maps_units_and_does_not_invent_missing_data() {
        let mut flow = Flow::default();
        flow.add(Kind::Investor,&json!({
            "foreigner":{"netBuyVolume":"-15"},
            "institution":{"netBuyVolume":"40","breakdown":{"pensionFund":{"netBuyVolume":"31"},"trust":{"netBuyVolume":"-14"}}},
            "foreignerHolding":{"holdingRate":"0.5089"}
        })).unwrap();
        assert_eq!(flow.foreign, Some(-15));
        assert_eq!(flow.other, Some(23));
        assert_eq!(flow.retail, None);
        assert!((flow.foreign_rate.unwrap() - 50.89).abs() < 1e-9);
        flow.add(
            Kind::Short,
            &json!({"shortSellingVolume":"0","shortSellingVolumeRate":null}),
        )
        .unwrap();
        assert_eq!(flow.short_volume, Some(0));
        assert!(flow.short_ratio.is_none());
        flow.add(
            Kind::Program,
            &json!({"arbitrage":{"netBuyVolume":"-5"},"nonArbitrage":{"netBuyVolume":"4"}}),
        )
        .unwrap();
        assert_eq!(flow.program, Some(-1));
        flow.add(Kind::Credit,&json!({"marginLoan":{"balanceQuantity":"133","balanceRate":"0.003"},"stockLoan":{"balanceQuantity":"4"}})).unwrap();
        assert_eq!(flow.credit, Some(133));
        assert_eq!(flow.stock_loan, Some(4));
        assert_eq!(flow.credit_rate, Some(0.3));
        flow.add(Kind::Lending, &json!({"balanceAmount":"150000000"}))
            .unwrap();
        assert_eq!(flow.loan, Some(1.5));
        assert!(quantity(&json!("NaN")).is_err());
    }
}
