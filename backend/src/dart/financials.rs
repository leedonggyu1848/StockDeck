use crate::{
    dates::{parse, stamp},
    error::{Error, Result},
};
use serde::{Deserialize, Serialize};
use serde_json::Value;

#[derive(Debug, Serialize, Deserialize)]
pub struct Annual {
    pub year: i32,
    pub time: i64,
    pub receipt: String,
    pub consolidated: bool,
    // 매출액·영업이익·순이익은 억 원 단위, 주당 값은 원 단위다.
    pub sales: Option<f64>,
    pub profit: Option<f64>,
    pub net: Option<f64>,
    pub eps: Option<f64>,
    pub bps: Option<f64>,
    pub dividend: Option<f64>,
    pub margin: Option<f64>,
    pub roe: Option<f64>,
    pub details: Option<Details>,
    #[serde(rename = "equityBasis", skip_serializing_if = "Option::is_none")]
    pub equity_basis: Option<EquityBasis>,
}

// 원 단위 자기자본·순이익과 유통주식 수를 그대로 보낸다.
// 자본총계와 지배기업 자본을 섞어 화면에서 역산하지 않도록 한다.
#[derive(Debug, Serialize, Deserialize)]
pub struct EquityBasis {
    parent: bool,
    current: Option<f64>,
    previous: Option<f64>,
    earnings: Option<f64>,
    shares: Option<f64>,
}

#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Details {
    assets: Option<f64>,
    equity: Option<f64>,
    liabilities: Option<f64>,
    cash: Option<f64>,
    inventory: Option<f64>,
    receivables: Option<f64>,
    current_ratio: Option<f64>,
    roa: Option<f64>,
    gross_margin: Option<f64>,
    operating: Option<f64>,
    investing: Option<f64>,
    financing: Option<f64>,
    capex: Option<f64>,
    buyback: Option<f64>,
    issued: Option<f64>,
    treasury: Option<f64>,
    retired: Option<f64>,
    net_debt: Option<f64>,
    coverage: Option<f64>,
    roic: Option<f64>,
    ebitda: Option<f64>,
}

fn number(value: &Value) -> Option<f64> {
    let n = if let Some(s) = value.as_str() {
        let raw = s.trim().replace(',', "");
        match raw.strip_prefix('(').and_then(|v| v.strip_suffix(')')) {
            Some(amount) => -amount.parse::<f64>().ok()?,
            None => raw.parse().ok()?,
        }
    } else {
        value.as_f64()?
    };
    n.is_finite().then_some(n)
}

pub(super) fn ratio(value: Option<f64>, base: Option<f64>) -> Option<f64> {
    Some(value? / base.filter(|n| *n > 0.0)?)
}

fn account<'a>(
    rows: &'a [Value],
    statements: &[&str],
    ids: &[&str],
    names: &[&str],
) -> Option<&'a Value> {
    let matches =
        |row: &&Value| row["currency"] == "KRW" && statements.iter().any(|s| row["sj_div"] == *s);
    ids.iter()
        .find_map(|id| {
            rows.iter().filter(matches).find(|r| {
                let actual = r["account_id"].as_str().unwrap_or_default();
                actual == *id
                    || actual
                        .strip_prefix("ifrs_")
                        .is_some_and(|old| Some(old) == id.strip_prefix("ifrs-full_"))
            })
        })
        .or_else(|| {
            names
                .iter()
                .find_map(|n| rows.iter().filter(matches).find(|r| r["account_nm"] == *n))
        })
}

#[derive(Debug, Serialize, Deserialize)]
pub(super) struct Income {
    pub sales: Option<f64>,
    pub profit: Option<f64>,
    pub net: Option<f64>,
}

fn income(rows: &[Value], id: &str, names: &[&str], field: &str) -> Option<f64> {
    account(rows, &["IS", "CIS"], &[id], names).and_then(|v| number(&v[field]))
}

impl Income {
    // 3개월·누적·연간 모두 같은 원화 손익계정에서 억 원으로 변환한다.
    pub fn read(rows: &[Value], field: &str) -> Self {
        let amount = |id, names: &[&str]| income(rows, id, names, field).map(|n| n / 1e8);
        Self {
            sales: amount(
                "ifrs-full_Revenue",
                &["매출액", "영업수익", "매출액(영업수익)"],
            ),
            profit: amount("dart_OperatingIncomeLoss", &["영업이익", "영업이익(손실)"]),
            net: amount(
                "ifrs-full_ProfitLoss",
                &[
                    "당기순이익",
                    "당기순이익(손실)",
                    "분기순이익",
                    "반기순이익",
                    "분기순이익(손실)",
                    "반기순이익(손실)",
                ],
            ),
        }
    }
}

pub fn summarize(
    year: i32,
    consolidated: bool,
    rows: &[Value],
    stocks: &[Value],
    dividends: &[Value],
) -> Result<Annual> {
    let receipt = super::receipt(&rows.first().ok_or(Error::InvalidData)?["rcept_no"])?;
    let time = stamp(parse(&receipt[..8])?);
    let Income { sales, profit, net } = Income::read(rows, "thstrm_amount");
    let eps = income(
        rows,
        "ifrs-full_BasicEarningsLossPerShare",
        &["기본주당이익", "기본주당순이익", "기본주당이익(손실)"],
        "thstrm_amount",
    );

    // 지배기업 소유주 기준을 우선하되 분자와 분모의 범위를 섞지 않는다.
    let parent = account(
        rows,
        &["BS"],
        &["ifrs-full_EquityAttributableToOwnersOfParent"],
        &[],
    );
    let equity = parent.or_else(|| account(rows, &["BS"], &["ifrs-full_Equity"], &["자본총계"]));
    let earnings = if parent.is_some() {
        income(
            rows,
            "ifrs-full_ProfitLossAttributableToOwnersOfParent",
            &[],
            "thstrm_amount",
        )
    } else {
        net.map(|n| n * 1e8)
    };
    let current = equity.and_then(|v| number(&v["thstrm_amount"]));
    let previous = equity.and_then(|v| number(&v["frmtrm_amount"]));
    let roe = ratio(earnings, current.zip(previous).map(|(a, b)| (a + b) / 2.)).map(|v| v * 100.);

    let dividend = dividends
        .iter()
        .find(|r| {
            r["se"]
                .as_str()
                .is_some_and(|v| v.replace(' ', "") == "주당현금배당금(원)")
                && r["stock_knd"]
                    .as_str()
                    .is_some_and(|v| v.trim() == "보통주")
        })
        .and_then(|r| number(&r["thstrm"]));
    let amount = |statement, id, name, field: &str| {
        account(rows, &[statement], &[id], &[name])
            .and_then(|v| number(&v[field]))
            .map(|v| v / 1e8)
    };
    let balance = |id, name| amount("BS", id, name, "thstrm_amount");
    let flow = |id, name| amount("CF", id, name, "thstrm_amount");
    let assets = balance("ifrs-full_Assets", "자산총계");
    let prior = amount("BS", "ifrs-full_Assets", "자산총계", "frmtrm_amount");
    let count = |key: &str| {
        stocks
            .iter()
            .find(|r| r["se"] == "합계")
            .and_then(|r| number(&r[key]))
    };
    let cash = balance("ifrs-full_CashAndCashEquivalents", "현금및현금성자산");
    // 총차입금이 명시된 경우에만 사용한다. 개별 계정 누락을 0원으로 간주하지 않는다.
    let debt = balance("ifrs-full_Borrowings", "차입금총계");
    let net_debt = debt.zip(cash).map(|(loans, cash)| loans - cash);
    let capital = balance("ifrs-full_Equity", "자본총계")
        .zip(net_debt)
        .map(|(a, b)| a + b);
    let pnl = |id, names: &[&str]| income(rows, id, names, "thstrm_amount").map(|v| v / 1e8);
    let tax_rate = ratio(
        pnl(
            "ifrs-full_IncomeTaxExpenseContinuingOperations",
            &["법인세비용"],
        ),
        pnl("ifrs-full_ProfitLossBeforeTax", &["법인세비용차감전순이익"]),
    );
    let nopat = profit.zip(tax_rate).map(|(p, t)| p * (1. - t));
    let depreciation = flow(
        "ifrs-full_AdjustmentsForDepreciationAndAmortisationExpense",
        "감가상각비 및 무형자산상각비",
    );
    let details = Details {
        issued: count("istc_totqy"),
        treasury: count("tesstk_co"),
        retired: count("profit_incnr"),
        buyback: flow(
            "ifrs-full_PaymentsToAcquireOrRedeemEntitysShares",
            "자기주식의 취득",
        )
        .map(f64::abs),
        net_debt,
        coverage: ratio(profit, pnl("ifrs-full_InterestExpense", &["이자비용"])),
        roic: ratio(nopat, capital).map(|v| v * 100.),
        ebitda: profit.zip(depreciation).map(|(p, d)| p + d),
        assets,
        equity: balance("ifrs-full_Equity", "자본총계"),
        liabilities: balance("ifrs-full_Liabilities", "부채총계"),
        cash,
        inventory: balance("ifrs-full_Inventories", "재고자산"),
        receivables: balance("ifrs-full_TradeReceivables", "매출채권"),
        current_ratio: ratio(
            balance("ifrs-full_CurrentAssets", "유동자산"),
            balance("ifrs-full_CurrentLiabilities", "유동부채"),
        )
        .map(|v| v * 100.),
        roa: ratio(net, assets.zip(prior).map(|(a, b)| (a + b) / 2.)).map(|v| v * 100.),
        gross_margin: ratio(pnl("ifrs-full_GrossProfit", &["매출총이익"]), sales).map(|v| v * 100.),
        operating: flow(
            "ifrs-full_CashFlowsFromUsedInOperatingActivities",
            "영업활동현금흐름",
        ),
        investing: flow(
            "ifrs-full_CashFlowsFromUsedInInvestingActivities",
            "투자활동현금흐름",
        ),
        financing: flow(
            "ifrs-full_CashFlowsFromUsedInFinancingActivities",
            "재무활동현금흐름",
        ),
        capex: flow(
            "ifrs-full_PurchaseOfPropertyPlantAndEquipmentClassifiedAsInvestingActivities",
            "유형자산의 취득",
        )
        .map(f64::abs),
    };
    let shares = count("distb_stock_co");
    Ok(Annual {
        equity_basis: Some(EquityBasis {
            parent: parent.is_some(),
            current,
            previous,
            earnings,
            shares,
        }),
        details: Some(details),
        time,
        receipt,
        year,
        consolidated,
        sales,
        profit,
        net,
        eps,
        bps: ratio(current, shares),
        dividend,
        margin: ratio(profit, sales).map(|v| v * 100.),
        roe,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn respects_statement_currency_sign_and_units() {
        let rows = [
            json!({"rcept_no":"20250321000001","currency":"USD","sj_div":"IS","account_nm":"매출액","thstrm_amount":"7"}),
            json!({"currency":"KRW","sj_div":"IS","account_nm":"매출액","thstrm_amount":"100,000,000"}),
            json!({"currency":"KRW","sj_div":"IS","account_id":"dart_OperatingIncomeLoss","thstrm_amount":"(2000000)"}),
            json!({"currency":"KRW","sj_div":"IS","account_id":"ifrs-full_ProfitLoss","thstrm_amount":"2000"}),
            json!({"currency":"KRW","sj_div":"CF","account_nm":"유형자산의 취득","thstrm_amount":"(350000000)"}),
            json!({"currency":"KRW","sj_div":"IS","account_nm":"매출총이익","thstrm_amount":"25000000"}),
            json!({"currency":"KRW","sj_div":"SCE","account_id":"ifrs-full_Equity","thstrm_amount":"2"}),
            json!({"currency":"KRW","sj_div":"BS","account_id":"ifrs-full_Equity","thstrm_amount":"30000","frmtrm_amount":"10000"}),
        ];
        let result = summarize(
            2024,
            true,
            &rows,
            &[json!({"se":"합계","distb_stock_co":"300","profit_incnr":"20"})],
            &[],
        )
        .unwrap();
        assert_eq!(result.sales, Some(1.));
        assert_eq!(result.margin, Some(-2.));
        assert_eq!(result.bps, Some(100.));
        assert_eq!(result.roe, Some(10.));
        assert_eq!(result.dividend, None);
        assert_eq!(result.eps, None);
        let details = result.details.unwrap();
        assert_eq!(details.retired, Some(20.));
        assert_eq!(details.capex, Some(3.5));
        assert_eq!(details.gross_margin, Some(25.));
        assert_eq!(details.operating, None);
    }

    #[test]
    fn equity_basis_tracks_inputs_without_mixing_parent_and_group() {
        let mut rows = vec![
            json!({"rcept_no":"20260310000001","currency":"KRW","sj_div":"IS","account_id":"ifrs-full_ProfitLoss","thstrm_amount":"800"}),
            json!({"currency":"KRW","sj_div":"BS","account_id":"ifrs-full_Equity","thstrm_amount":"1200","frmtrm_amount":"1000"}),
            json!({"currency":"KRW","sj_div":"BS","account_id":"ifrs-full_EquityAttributableToOwnersOfParent","thstrm_amount":"600","frmtrm_amount":"400"}),
        ];
        let partial = summarize(2025, true, &rows, &[], &[]).unwrap();
        assert_eq!(partial.roe, None);
        assert_eq!(partial.bps, None);
        rows.push(json!({"currency":"KRW","sj_div":"IS","account_id":"ifrs-full_ProfitLossAttributableToOwnersOfParent","thstrm_amount":"50"}));
        let stocks = [json!({"se":"합계","distb_stock_co":"30"})];
        let report = summarize(2025, true, &rows, &stocks, &[]).unwrap();
        assert_eq!(report.roe, Some(10.));
        assert_eq!(report.bps, Some(20.));
        let mut data = serde_json::to_value(report).unwrap();
        assert_eq!(
            data["equityBasis"],
            json!({"parent":true, "current":600., "previous":400., "earnings":50., "shares":30.})
        );
        data.as_object_mut().unwrap().remove("equityBasis");
        assert!(
            serde_json::from_value::<Annual>(data)
                .unwrap()
                .equity_basis
                .is_none()
        );
    }

    #[test]
    fn missing_values_are_not_zeros() {
        assert_eq!(number(&json!("-")), None);
        assert_eq!(number(&json!("0")), Some(0.));
        assert_eq!(ratio(Some(123.), Some(0.)), None);
    }
}
