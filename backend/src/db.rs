use crate::error::{Error, Result};
use chrono::Utc;
use rusqlite::{Connection, OptionalExtension, params};
use serde::{Serialize, de::DeserializeOwned};
use std::{
    path::{Path, PathBuf},
    time::Duration,
};

#[derive(Clone)]
pub struct Db(PathBuf);

impl Db {
    pub fn open(path: &Path) -> Result<Self> {
        let db = Self(path.to_owned());
        let conn = db.connect()?;
        conn.execute_batch(include_str!("schema.sql"))?;
        crate::benchmarks::backfill(&conn)?;
        Ok(db)
    }

    fn connect(&self) -> Result<Connection> {
        let conn = Connection::open(&self.0)?;
        conn.busy_timeout(Duration::from_secs(5))?;
        Ok(conn)
    }

    // SQLite와 분석 계산은 HTTP 비동기 실행기를 점유하지 않도록 격리한다.
    pub async fn run<T: Send + 'static>(
        &self,
        f: impl FnOnce(&mut Connection) -> Result<T> + Send + 'static,
    ) -> Result<T> {
        let db = self.clone();
        tokio::task::spawn_blocking(move || f(&mut db.connect()?))
            .await
            .map_err(|_| Error::Internal)?
    }

    pub async fn cached<T: DeserializeOwned + Send + 'static>(
        &self,
        name: String,
        ttl: i64,
    ) -> Result<Option<T>> {
        let since = Utc::now().timestamp() - ttl;
        self.run(move |db| {
            let row: Option<String> = db
                .query_row(
                    "SELECT value FROM cache WHERE name=? AND updated>?",
                    params![name, since],
                    |r| r.get(0),
                )
                .optional()?;
            Ok(row.and_then(|s| serde_json::from_str(&s).ok()))
        })
        .await
    }

    pub async fn save(&self, name: String, value: &impl Serialize) -> Result<()> {
        let json = serde_json::to_string(value).map_err(|_| Error::InvalidData)?;
        self.run(move |db| {
            db.execute(
                "INSERT OR REPLACE INTO cache VALUES (?,unixepoch(),?)",
                params![name, json],
            )?;
            Ok(())
        })
        .await
    }
}

pub fn valid_code(code: &str) -> bool {
    code.len() == 6
        && code
            .bytes()
            .all(|c| c.is_ascii_digit() || c.is_ascii_uppercase())
}
