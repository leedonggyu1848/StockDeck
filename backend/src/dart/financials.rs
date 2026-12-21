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
        .find_map(|id| rows.iter().filter(matches).find(|r| r["account_id"] == *id))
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
    let shares = stocks
        .iter()
        .find(|r| r["se"] == "합계")
        .and_then(|r| number(&r["distb_stock_co"]));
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
    Ok(Annual {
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
            json!({"currency":"KRW","sj_div":"SCE","account_id":"ifrs-full_Equity","thstrm_amount":"2"}),
            json!({"currency":"KRW","sj_div":"BS","account_id":"ifrs-full_Equity","thstrm_amount":"30000","frmtrm_amount":"10000"}),
        ];
        let result = summarize(
            2024,
            true,
            &rows,
            &[json!({"se":"합계","distb_stock_co":"300"})],
            &[],
        )
        .unwrap();
        assert_eq!(result.sales, Some(1.));
        assert_eq!(result.margin, Some(-2.));
        assert_eq!(result.bps, Some(100.));
        assert_eq!(result.roe, Some(10.));
        assert_eq!(result.dividend, None);
        assert_eq!(result.eps, None);
    }

    #[test]
    fn missing_values_are_not_zeros() {
        assert_eq!(number(&json!("-")), None);
        assert_eq!(number(&json!("0")), Some(0.));
        assert_eq!(ratio(Some(123.), Some(0.)), None);
    }
}
