mod archive;
mod directory;
pub mod filings;
pub mod financials;
pub mod quarters;

use crate::{
    dates,
    db::{Db, valid_code},
    error::{Error, Result},
    net::Provider,
};
use chrono::{Datelike, Utc};
use directory::Directory;
use filings::Filing;
use financials::Annual;
use serde::{Deserialize, Serialize, de::DeserializeOwned};
use serde_json::Value;
use std::{sync::Arc, time::Instant};
use tokio::sync::Mutex;
use tracing::{debug, info, warn};

const FIRST_STATEMENT_YEAR: i32 = 2015;

#[derive(Clone)]
pub struct Dart {
    db: Db,
    http: Provider,
    directory: Arc<Mutex<Option<(Instant, Directory)>>>,
    // 같은 종류의 중복 요청은 먼저 끝난 응답의 캐시를 재사용한다.
    profiles: crate::net::KeyLocks,
    reports: crate::net::KeyLocks,
    interim: crate::net::KeyLocks,
    archives: crate::net::KeyLocks,
}

#[derive(Serialize, Deserialize)]
pub struct Cached<T> {
    updated: i64,
    warning: Option<String>,
    data: T,
}

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Profile {
    name: String,
    english: String,
    ceo: String,
    address: String,
    industry_code: String,
    established: String,
    fiscal_month: String,
    homepage: String,
    filing_count: Option<usize>,
    filings: Vec<Filing>,
}

fn receipt(value: &Value) -> Result<String> {
    let n = value.as_str().ok_or(Error::InvalidData)?;
    if n.len() != 14 || !n.bytes().all(|c| c.is_ascii_digit()) {
        return Err(Error::InvalidData);
    }
    Ok(n.to_owned())
}

fn check(status: &str) -> Result<()> {
    match status {
        "000" | "013" => Ok(()),
        "010" | "011" | "012" | "901" => Err(Error::Unauthorized),
        "020" => Err(Error::Limited),
        "800" | "900" => Err(Error::Unavailable),
        _ => Err(Error::InvalidData),
    }
}

fn text(value: &Value) -> String {
    value.as_str().unwrap_or_default().trim().to_owned()
}

impl Dart {
    pub fn new(db: Db, http: Provider) -> Self {
        Self {
            db,
            http,
            directory: Default::default(),
            profiles: Default::default(),
            reports: Default::default(),
            interim: Default::default(),
            archives: Default::default(),
        }
    }
    pub fn configured(&self) -> bool {
        self.http.configured()
    }

    async fn request(&self, path: &str, params: &[(&str, &str)]) -> Result<Vec<u8>> {
        self.http
            .get(|c, key| {
                c.get(format!("https://opendart.fss.or.kr/api/{path}"))
                    .query(&[("crtfc_key", key)])
                    .query(params)
            })
            .await
    }

    async fn json(&self, path: &str, params: &[(&str, &str)]) -> Result<Value> {
        let bytes = self.request(path, params).await?;
        let data: Value = serde_json::from_slice(&bytes).map_err(|_| Error::InvalidData)?;
        let status = data["status"].as_str().ok_or(Error::InvalidData)?;
        check(status).inspect_err(|error| warn!(path, ?error, "OpenDART request failed"))?;
        Ok(data)
    }

    async fn list(&self, path: &str, params: &[(&str, &str)]) -> Result<Vec<Value>> {
        let mut data = self.json(path, params).await?;
        if data["status"] == "013" {
            return Ok(Vec::new());
        }
        if let Value::Array(rows) = data["list"].take() {
            return Ok(rows);
        }
        Err(Error::InvalidData)
    }

    async fn corporation(&self, code: &str) -> Result<String> {
        let mut slot = self.directory.lock().await;
        if slot
            .as_ref()
            .is_none_or(|(at, _)| at.elapsed().as_secs() > 86_400)
        {
            let cache = "dart.directory".to_owned();
            let companies = if let Some(map) = self.db.cached(cache.clone(), 86_400).await? {
                map
            } else {
                let bytes = self.request("corpCode.xml", &[]).await?;
                let map = tokio::task::spawn_blocking(move || directory::unzip(bytes))
                    .await
                    .map_err(|_| Error::Internal)??;
                info!(companies = map.len(), "OpenDART directory loaded");
                self.db.save(cache, &map).await?;
                map
            };
            *slot = Some((Instant::now(), companies))
        }
        slot.as_ref()
            .and_then(|(_, map)| map.get(code))
            .cloned()
            .ok_or(Error::NotFound)
    }

    async fn cached<T: Serialize + DeserializeOwned + Send + 'static>(
        &self,
        code: &str,
        kind: &str,
        ttl: i64,
        locks: &crate::net::KeyLocks,
        load: impl AsyncFnOnce(String) -> Result<T>,
    ) -> Result<Cached<T>> {
        if !valid_code(code) {
            return Err(Error::BadRequest);
        }
        let key = format!("dart.{kind}.{code}");
        // 오래 걸리는 외부 호출과 무관하게 캐시를 조회한다. 잠금을 기다렸다면 다시 확인한다.
        let lock = locks.for_key(&key);
        let mut guard = lock.try_lock().ok();
        let stored = loop {
            let cached: Option<Cached<T>> = self.db.cached(key.clone(), i64::MAX).await?;
            match cached {
                Some(entry) if Utc::now().timestamp() - entry.updated < ttl => {
                    debug!(kind, "OpenDART cache hit");
                    return Ok(entry);
                }
                stale if guard.is_some() => break stale,
                _ => guard = Some(lock.lock().await),
            }
        };
        let fetch = async { load(self.corporation(code).await?).await };
        match fetch.await {
            Ok(data) => {
                let entry = Cached {
                    data,
                    updated: Utc::now().timestamp(),
                    warning: None,
                };
                self.db.save(key, &entry).await?;
                info!(kind, "OpenDART cache updated");
                Ok(entry)
            }
            Err(error) => {
                warn!(kind, ?error, "OpenDART refresh failed");
                // 조회 기간 확장 후 첫 갱신이 실패해도 이전 버전에서 저장한 실적은 유지한다.
                let mut cached = match (stored, kind.strip_suffix(".full")) {
                    (Some(entry), _) => entry,
                    (None, Some(old)) => self
                        .db
                        .cached(format!("dart.{old}.{code}"), i64::MAX)
                        .await?
                        .ok_or(error)?,
                    (None, None) => return Err(error),
                };
                cached.warning = Some(error.message().to_owned());
                Ok(cached)
            }
        }
    }

    pub async fn company(&self, code: &str) -> Result<Cached<Profile>> {
        self.cached(code, "company", 3600, &self.profiles, async |corp| {
            let info = self.json("company.json", &[("corp_code", &corp)]).await?;
            if info["status"] == "013" {
                return Err(Error::NotFound);
            }
            let first = self.latest(&corp).await?;
            Ok(Profile {
                name: text(&info["corp_name"]),
                english: text(&info["corp_name_eng"]),
                ceo: text(&info["ceo_nm"]),
                address: text(&info["adres"]),
                homepage: text(&info["hm_url"]),
                industry_code: text(&info["induty_code"]),
                fiscal_month: text(&info["acc_mt"]),
                established: text(&info["est_dt"]),
                filing_count: Some(first.total),
                filings: first.rows,
            })
        })
        .await
    }

    async fn statement(
        &self,
        corp: &str,
        year: i32,
        report: &str,
    ) -> Result<Option<(bool, Vec<Value>)>> {
        let year = year.to_string();
        for basis in ["CFS", "OFS"] {
            let rows = self
                .list(
                    "fnlttSinglAcntAll.json",
                    &[
                        ("corp_code", corp),
                        ("bsns_year", &year),
                        ("reprt_code", report),
                        ("fs_div", basis),
                    ],
                )
                .await?;
            if !rows.is_empty() {
                return Ok(Some((basis == "CFS", rows)));
            }
        }
        Ok(None)
    }

    async fn annual(&self, corp: &str, year: i32) -> Result<Option<Annual>> {
        let year_text = year.to_string();
        let params = [
            ("corp_code", corp),
            ("bsns_year", year_text.as_str()),
            ("reprt_code", "11011"),
        ];
        let Some((consolidated, rows)) = self.statement(corp, year, "11011").await? else {
            return Ok(None);
        };
        let (shares, dividend) = tokio::try_join!(
            self.list("stockTotqySttus.json", &params),
            self.list("alotMatter.json", &params),
        )?;
        financials::summarize(year, consolidated, &rows, &shares, &dividend).map(Some)
    }

    async fn statements(&self, code: &str) -> Result<Cached<Vec<Annual>>> {
        self.cached(code, "annual.full", 86_400, &self.reports, async |corp| {
            let year = dates::today().year();
            let mut annual = Vec::new();
            for y in FIRST_STATEMENT_YEAR..year {
                if let Some(report) = self.annual(&corp, y).await? {
                    annual.push(report)
                }
            }
            Ok(annual)
        })
        .await
    }

    pub async fn financials(&self, code: &str) -> Result<Cached<Vec<Annual>>> {
        let (recent, archive) = tokio::join!(self.statements(code), self.archived_annuals(code));
        let mut recent = recent?;
        match archive {
            Ok(mut older) => {
                older.data.append(&mut recent.data);
                recent.data = older.data;
                recent.warning = recent.warning.or(older.warning);
            }
            Err(error) => {
                warn!(?error, "OpenDART historical annuals unavailable");
                recent.warning.get_or_insert_with(|| {
                    format!("과거 사업보고서 조회 실패. {}", error.message())
                });
            }
        }
        Ok(recent)
    }
}
