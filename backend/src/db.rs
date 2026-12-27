use crate::error::{Error, Result};
use postgres::{Client, IsolationLevel, NoTls, Transaction};
use r2d2_postgres::PostgresConnectionManager;
use serde::{Serialize, de::DeserializeOwned};
use std::{path::Path, time::Duration};

#[derive(Clone)]
pub struct Db(std::sync::Arc<Connections>);
type Pool = r2d2::Pool<PostgresConnectionManager<NoTls>>;
struct Connections(Option<Pool>);
impl Connections {
    fn get(
        &self,
    ) -> std::result::Result<r2d2::PooledConnection<PostgresConnectionManager<NoTls>>, r2d2::Error>
    {
        self.0.as_ref().unwrap().get()
    }
}
impl Drop for Connections {
    fn drop(&mut self) {
        // 종료 중인 Tokio는 spawn_blocking을 거절하고 호출 스레드에서 클로저를 버린다.
        // 마지막 풀의 동기 postgres 클라이언트는 별도 스레드에서 정리하고 완료까지 기다린다.
        if tokio::runtime::Handle::try_current().is_ok() {
            std::thread::scope(|scope| {
                scope.spawn(|| drop(self.0.take()));
            });
        }
    }
}

impl Db {
    fn pool(url: &str, test: bool) -> Result<Self> {
        let mut config = url.trim().parse::<postgres::Config>()?;
        config.options(if test {
            "-c search_path=pg_temp"
        } else {
            "-c search_path=stockdeck"
        });
        let pool = r2d2::Pool::builder()
            .max_size(if test { 1 } else { 8 })
            .min_idle(Some(1))
            .connection_timeout(Duration::from_secs(10))
            .build(PostgresConnectionManager::new(config, NoTls))
            .map_err(|_| Error::Storage)?;
        Ok(Self(std::sync::Arc::new(Connections(Some(pool)))))
    }
    pub fn open(url: &str, path: &Path) -> Result<Self> {
        let db = Self::pool(url, false)?;
        let mut conn = db.0.get().map_err(|_| Error::Storage)?;
        let mut tx = conn.transaction()?;
        tx.batch_execute(
            "SELECT pg_advisory_xact_lock(829355101); CREATE SCHEMA IF NOT EXISTS stockdeck",
        )?;
        tx.batch_execute(include_str!("schema.sql"))?;
        crate::migration::import(&mut tx, path)?;
        if tx
            .query_opt("SELECT 1 FROM migrations WHERE name='pattern-days-v1'", &[])?
            .is_none()
        {
            tx.batch_execute("INSERT INTO pattern_days SELECT day,array_agg(code ORDER BY code),array_agg(close ORDER BY code),array_agg(volume ORDER BY code)
             FROM prices WHERE open>0 AND high>0 AND low>0 AND close>0 AND volume>0 GROUP BY day;
             INSERT INTO migrations VALUES ('pattern-days-v1')")?;
        }
        crate::benchmarks::backfill(&mut tx)?;
        tx.commit()?;
        Ok(db)
    }
    #[cfg(test)]
    pub fn test() -> Self {
        let db = Self::pool(&test_url(), true).unwrap();
        db.0.get()
            .unwrap()
            .batch_execute(include_str!("schema.sql"))
            .unwrap();
        db
    }
    pub async fn run<T: Send + 'static>(
        &self,
        f: impl FnOnce(&mut Client) -> Result<T> + Send + 'static,
    ) -> Result<T> {
        let pool = self.0.clone();
        tokio::task::spawn_blocking(move || {
            let mut conn = pool.get().map_err(|_| Error::Storage)?;
            f(&mut conn)
        })
        .await
        .map_err(|_| Error::Internal)?
    }
    pub async fn cached<T: DeserializeOwned + Send + 'static>(
        &self,
        name: String,
        ttl: i64,
    ) -> Result<Option<T>> {
        let since = crate::dates::now_seconds() - ttl;
        self.run(move |db| {
            let row = db.query_opt(
                "SELECT value FROM cache WHERE name=$1 AND updated>$2",
                &[&name, &since],
            )?;
            Ok(row.and_then(|r| serde_json::from_str(r.get(0)).ok()))
        })
        .await
    }
    pub async fn save(&self, name: String, value: &impl Serialize) -> Result<()> {
        let json = serde_json::to_string(value).map_err(|_| Error::InvalidData)?;
        self.run(move|db|{
            db.execute("INSERT INTO cache VALUES ($1, $2, $3) ON CONFLICT(name) DO UPDATE SET updated=excluded.updated,value=excluded.value",&[&name,&crate::dates::now_seconds(),&json])?;
            Ok(())
        }).await
    }
}

// 한 응답을 만드는 동안 수집이 진행돼도 모든 질의는 같은 시점의 자료를 본다.
pub fn read_snapshot<T>(
    db: &mut Client,
    read: impl FnOnce(&mut Transaction<'_>) -> Result<T>,
) -> Result<T> {
    let mut tx = db
        .build_transaction()
        .isolation_level(IsolationLevel::RepeatableRead)
        .read_only(true)
        .start()?;
    let value = read(&mut tx)?;
    tx.commit()?;
    Ok(value)
}

#[cfg(test)]
fn test_url() -> String {
    std::env::var("STOCKDECK_TEST_DATABASE_URL").unwrap_or_else(|_| {
        std::fs::read_to_string("../data/postgres.url").expect("run npm run test:rust")
    })
}
#[cfg(test)]
pub fn test_client() -> Client {
    let mut db = Client::connect(test_url().trim(), NoTls).unwrap();
    db.batch_execute("SET search_path=pg_temp").unwrap();
    db.batch_execute(include_str!("schema.sql")).unwrap();
    db
}
pub fn valid_code(code: &str) -> bool {
    code.len() == 6
        && code
            .bytes()
            .all(|c| c.is_ascii_digit() || c.is_ascii_uppercase())
}

#[cfg(test)]
mod tests {
    use super::Db;
    use std::sync::mpsc;
    use tokio::runtime::Builder;

    #[test]
    fn snapshot_excludes_an_interleaved_commit_until_the_next_read() {
        let mut reader = super::test_client();
        let mut writer = super::test_client();
        // pg_visible_in_snapshot은 주어진 트랜잭션의 커밋이 현재 읽기에 보이는지 알려 준다.
        let visible = "SELECT pg_visible_in_snapshot($1::text::xid8, pg_current_snapshot())";
        let id: String = super::read_snapshot(&mut reader, |tx| {
            let row = tx.query_one(
                "SELECT current_setting('transaction_read_only'),pg_current_snapshot()::text",
                &[],
            )?;
            assert_eq!(row.get::<_, String>(0), "on");
            let committed: String = writer
                .query_one("SELECT pg_current_xact_id()::text", &[])?
                .get(0);
            assert!(!tx.query_one(visible, &[&committed])?.get::<_, bool>(0));
            Ok(committed)
        })
        .unwrap();
        assert!(reader.query_one(visible, &[&id]).unwrap().get::<_, bool>(0));
    }

    #[test]
    fn last_pool_owner_can_drop_after_blocking_executor_stops() {
        // 취소된 작업 안에서 발생한 패닉은 Tokio가 잡으므로 연결 정리 시점에 확인한다.
        struct Closed(mpsc::Sender<bool>);
        impl Drop for Closed {
            fn drop(&mut self) {
                let _ = self.0.send(!std::thread::panicking());
            }
        }
        let db = Db::test();
        let (tx, rx) = mpsc::channel();
        let mut conn = db.0.get().unwrap();
        r2d2::PooledConnection::extensions_mut(&mut conn).insert(Closed(tx));
        drop(conn);
        let stopping = Builder::new_current_thread().build().unwrap();
        let handle = stopping.handle().clone();
        drop(stopping);

        // 종료 처리 중인 비동기 작업에서는 새 blocking 작업을 예약할 수 없다.
        let worker = Builder::new_current_thread().build().unwrap();
        worker.block_on(async move {
            let _guard = handle.enter();
            drop(db);
        });
        assert_eq!(rx.recv_timeout(std::time::Duration::from_secs(3)), Ok(true));
    }
}
