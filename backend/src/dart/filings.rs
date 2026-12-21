use super::{Cached, Dart, receipt, text};
use crate::{
    dates,
    error::{Error, Result},
};
use chrono::{Datelike, Duration, NaiveDate};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::HashSet;

#[derive(Serialize, Deserialize)]
pub struct Filing {
    pub time: i64,
    pub title: String,
    pub filer: String,
    pub receipt: String,
}

#[derive(Default)]
pub(super) struct Page {
    pub rows: Vec<Filing>,
    pub total: usize,
    pages: usize,
}

fn page(response: Value, number: usize) -> Result<Page> {
    if response["status"] == "013" && number == 1 {
        return Ok(Page::default());
    }
    let count = |key: &str| {
        response[key]
            .as_u64()
            .and_then(|n| usize::try_from(n).ok())
            .ok_or(Error::InvalidData)
    };
    let pages = count("total_page")?;
    let total = count("total_count")?;
    let list = response["list"].as_array().ok_or(Error::InvalidData)?;
    if count("page_no")? != number
        || pages < number
        || pages != total.div_ceil(100)
        || list.is_empty()
        || list.len() > 100
    {
        return Err(Error::InvalidData);
    }
    let mut rows = Vec::with_capacity(list.len());
    for row in list {
        rows.push(Filing {
            time: dates::stamp(dates::parse(&text(&row["rcept_dt"]))?),
            title: text(&row["report_nm"]),
            filer: text(&row["flr_nm"]),
            receipt: receipt(&row["rcept_no"])?,
        })
    }
    Ok(Page { rows, total, pages })
}

fn window(today: NaiveDate, year: Option<i32>) -> Result<(NaiveDate, NaiveDate)> {
    let Some(year) = year else {
        return Ok((today - Duration::days(365), today));
    };
    if !(1999..=today.year()).contains(&year) {
        return Err(Error::BadRequest);
    }
    Ok((
        NaiveDate::from_ymd_opt(year, 1, 1).ok_or(Error::BadRequest)?,
        NaiveDate::from_ymd_opt(year, 12, 31)
            .ok_or(Error::BadRequest)?
            .min(today),
    ))
}

impl Dart {
    async fn filing_page(
        &self,
        corp: &str,
        dates: (NaiveDate, NaiveDate),
        number: usize,
    ) -> Result<Page> {
        let data = self
            .json(
                "list.json",
                &[
                    ("corp_code", corp),
                    ("bgn_de", &dates.0.format("%Y%m%d").to_string()),
                    ("end_de", &dates.1.format("%Y%m%d").to_string()),
                    ("sort", "date"),
                    ("sort_mth", "desc"),
                    ("page_count", "100"),
                    ("page_no", &number.to_string()),
                ],
            )
            .await?;
        page(data, number)
    }

    // 개요와 첫 차트는 바로 열고, 전체 목록은 공시를 열 때만 수집한다.
    pub(super) async fn latest(&self, corp: &str) -> Result<Page> {
        self.filing_page(corp, window(dates::today(), None)?, 1)
            .await
    }

    pub async fn filings(&self, code: &str, year: Option<i32>) -> Result<Cached<Vec<Filing>>> {
        let today = dates::today();
        let dates = window(today, year)?;
        let kind = year.map_or_else(|| "filings.recent".to_owned(), |n| format!("filings.{n}"));
        let ttl = if dates.1 < today { 86400 } else { 3600 };
        self.cached(code, &kind, ttl, &self.archives, async |corp| {
            let Page {
                mut rows,
                total,
                pages,
            } = self.filing_page(&corp, dates, 1).await?;
            // 목록이 갱신되는 도중에 페이지가 밀리면 불완전한 결과를 저장하지 않는다.
            for number in 2..=pages {
                let next = self.filing_page(&corp, dates, number).await?;
                if next.total != total {
                    return Err(Error::Unavailable);
                }
                rows.extend(next.rows);
            }
            let unique: HashSet<_> = rows.iter().map(|row| &row.receipt).collect();
            if unique.len() != total || rows.len() != total {
                return Err(Error::InvalidData);
            }
            Ok(rows)
        })
        .await
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn validates_periods_and_respects_the_final_short_page() {
        let today = dates::parse("20260112").unwrap();
        assert!(window(today, Some(2027)).is_err());
        assert!(window(today, Some(1998)).is_err());
        assert_eq!(window(today, Some(2026)).unwrap().1, today);
        assert_eq!(
            window(today, Some(2024)).unwrap().1,
            dates::parse("20241231").unwrap()
        );
        let data = json!({"page_no":2,"total_count":101,"total_page":2,"list":[{"rcept_dt":"20240103","report_nm":"현금배당결정","rcept_no":"20240103001000","flr_nm":"테스트"}]});
        assert!(page(data.clone(), 1).is_err());
        let last = page(data, 2).unwrap();
        assert_eq!(last.total, 101);
        assert_eq!(last.rows[0].title, "현금배당결정");
        assert_eq!(page(json!({"status":"013"}), 1).unwrap().total, 0);
        assert!(page(json!({"status":"013"}), 2).is_err());
    }
}
