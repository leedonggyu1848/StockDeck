use super::{
    Cached, Dart,
    financials::{Annual, Income, ratio},
    receipt,
};
use crate::{
    dates,
    error::{Error, Result},
};
use serde::{Deserialize, Serialize};
use serde_json::Value;

#[derive(Debug, Serialize, Deserialize)]
pub struct Quarter {
    year: i32,
    quarter: u8,
    time: i64,
    receipt: String,
    consolidated: bool,
    #[serde(flatten)]
    income: Income,
    margin: Option<f64>,
}

fn interim(year: i32, quarter: u8, consolidated: bool, rows: &[Value]) -> Result<Quarter> {
    let receipt = receipt(&rows.first().ok_or(Error::InvalidData)?["rcept_no"])?;
    let income = Income::read(rows, "thstrm_amount");
    Ok(Quarter {
        year,
        quarter,
        consolidated,
        time: dates::stamp(dates::parse(&receipt[..8])?),
        receipt,
        margin: ratio(income.profit, income.sales).map(|n| n * 100.),
        income,
    })
}

// 사업보고서에는 연간 금액만 있다. 연간과 3분기 누적이 같은 기준일 때만
// 차액을 쓰며, 주당순이익처럼 가중평균 주식 수에 의존하는 값은 차감하지 않는다.
fn fourth(annual: &Annual, third: &Quarter, cumulative: Income) -> Option<Quarter> {
    if annual.year != third.year || third.quarter != 3 || annual.consolidated != third.consolidated
    {
        return None;
    }
    let difference = |total: Option<f64>, previous| total.zip(previous).map(|(a, b)| a - b);
    let income = Income {
        sales: difference(annual.sales, cumulative.sales),
        profit: difference(annual.profit, cumulative.profit),
        net: difference(annual.net, cumulative.net),
    };
    Some(Quarter {
        year: annual.year,
        quarter: 4,
        time: annual.time.max(third.time),
        receipt: annual.receipt.clone(),
        consolidated: annual.consolidated,
        margin: ratio(income.profit, income.sales).map(|n| n * 100.),
        income,
    })
}

impl Dart {
    pub async fn quarters(&self, code: &str) -> Result<Cached<Vec<Quarter>>> {
        self.cached(code, "quarters.full", 86400, &self.interim, async |corp| {
            let annual = self.statements(code).await?;
            if annual.warning.is_some() {
                return Err(Error::Unavailable);
            }
            let current = dates::today().year();
            let mut result = Vec::new();
            for year in super::FIRST_STATEMENT_YEAR..=current {
                let yearly = annual.data.iter().find(|r| r.year == year);
                for (quarter, report) in [(1, "11013"), (2, "11012"), (3, "11014")] {
                    let Some((consolidated, rows)) = self.statement(&corp, year, report).await?
                    else {
                        continue;
                    };
                    let item = interim(year, quarter, consolidated, &rows)?;
                    let last = yearly
                        .filter(|_| quarter == 3)
                        .and_then(|r| fourth(r, &item, Income::read(&rows, "thstrm_add_amount")));
                    result.push(item);
                    result.extend(last);
                }
            }
            Ok(result)
        })
        .await
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn reads_three_months_and_subtracts_only_a_matching_nine_month_total() {
        let rows = [
            json!({"currency":"KRW","sj_div":"IS","account_id":"ifrs-full_Revenue","thstrm_amount":"300000000","thstrm_add_amount":"900000000","rcept_no":"20251115000123"}),
            json!({"currency":"KRW","sj_div":"CIS","account_nm":"영업이익","thstrm_amount":"(30000000)","thstrm_add_amount":"75000000"}),
            json!({"currency":"USD","sj_div":"IS","account_nm":"분기순이익","thstrm_amount":"123456"}),
        ];
        let mut third = interim(2025, 3, true, &rows).unwrap();
        assert_eq!(third.income.sales, Some(3.));
        assert_eq!(third.margin, Some(-10.0));
        assert_eq!(third.income.net, None);
        let annual = Annual {
            equity_basis: None,
            details: None,
            year: 2025,
            time: third.time + 100,
            receipt: "20260315000001".into(),
            consolidated: true,
            sales: Some(12.),
            profit: Some(1.5),
            net: Some(0.5),
            eps: None,
            bps: None,
            dividend: None,
            roe: None,
            margin: None,
        };
        let fourth_quarter =
            fourth(&annual, &third, Income::read(&rows, "thstrm_add_amount")).unwrap();
        assert_eq!(fourth_quarter.time, annual.time);
        assert_eq!(fourth_quarter.income.sales, Some(3.));
        assert_eq!(fourth_quarter.margin, Some(25.));
        assert_eq!(fourth_quarter.income.net, None);
        third.consolidated = false;
        assert!(fourth(&annual, &third, Income::read(&rows, "thstrm_add_amount")).is_none());
    }
}
