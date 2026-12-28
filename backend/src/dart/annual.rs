use super::{Annual, Cached, Dart, FIRST_STATEMENT_YEAR, dates, valid_code};
use crate::error::{Error, Result};

const DAY: i64 = 86_400;

impl Dart {
    // 비교표에서는 한 사업연도만 요청한다. 이미 읽어 둔 전체 공시도 재사용한다.
    pub async fn annual_for(&self, code: &str, year: i32) -> Result<Cached<Vec<Annual>>> {
        if !valid_code(code) || !(FIRST_STATEMENT_YEAR..dates::today().year()).contains(&year) {
            return Err(Error::BadRequest);
        }
        let mut full: Option<Cached<Vec<Annual>>> = self
            .db
            .cached(format!("dart.annual.full.{code}"), i64::MAX)
            .await?;
        if let Some(entry) = &mut full {
            entry.data.retain(|r| r.year == year);
        }
        let prior = match full {
            Some(entry) if !entry.data.is_empty() => {
                if dates::now_seconds() - entry.updated < DAY {
                    return Ok(entry);
                }
                Some(entry)
            }
            _ => None,
        };
        let response = self
            .cached(
                code,
                &format!("annual.{year}"),
                DAY,
                &self.reports,
                async |corp| {
                    Ok(self
                        .annual(&corp, year)
                        .await?
                        .into_iter()
                        .collect::<Vec<_>>())
                },
            )
            .await;
        match (response, prior) {
            (Err(error), Some(mut stale)) => {
                stale.warning = Some(error.message().to_owned());
                Ok(stale)
            }
            (Ok(single), Some(mut stale))
                if single.warning.is_some() && single.updated < stale.updated =>
            {
                stale.warning = single.warning;
                Ok(stale)
            }
            (response, _) => response,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{db::Db, net::Provider};
    use serde_json::json;

    #[tokio::test]
    async fn reuses_only_requested_year_and_warns_when_offline() {
        let db = tokio::task::spawn_blocking(Db::test).await.unwrap();
        let offline = Provider::new(reqwest::Client::new(), "offline", None, 0);
        let dart = Dart::new(db.clone(), offline);
        let now = dates::now_seconds();
        for updated in [now, now - 2 * DAY] {
            let cached = json!({
                "updated": updated, "warning": null,
                "data": [
                    {"year": 2020, "time": 1, "receipt":"20210311000001", "consolidated":true,"sales":40.},
                    {"year": 2021, "time": 2, "receipt":"20220311000001", "consolidated":false,"sales":55.}
                ]
            });
            db.save("dart.annual.full.005930".to_string(), &cached)
                .await
                .unwrap();
            let row = dart.annual_for("005930", 2021).await.unwrap();
            assert_eq!(row.data.len(), 1);
            assert_eq!(row.data[0].sales, Some(55.));
            assert_eq!(row.updated, updated);
            assert_eq!(row.warning.is_some(), updated != now);
            assert!(matches!(
                dart.annual_for("005930", 2019).await,
                Err(Error::MissingKey)
            ));
        }
        db.save(
            "dart.annual.2019.005930".to_string(),
            &json!({"updated": now, "warning":null, "data":[]}),
        )
        .await
        .unwrap();
        let missing = dart.annual_for("005930", 2019).await.unwrap();
        assert!(missing.data.is_empty());
        assert!(missing.warning.is_none());
    }
}
