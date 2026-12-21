//! 토큰은 프로세스 메모리에서만 보관한다. 재발급 시 기존 토큰이 폐기되므로
//! 모든 시세 요청과 스트림이 동시에 한 번만 갱신한다.
use crate::{
    error::{Error, Result},
    net::{self, RateLimit},
};
use reqwest::{Client, StatusCode};
use serde::{Deserialize, de::DeserializeOwned};
use std::{sync::Arc, time::Duration};
use tokio::{
    sync::Mutex,
    time::{Instant, sleep},
};
use tracing::{debug, info, warn};

const BASE: &str = "https://openapi.tossinvest.com";

#[derive(Deserialize)]
struct Grant {
    access_token: String,
    expires_in: u64,
}

#[derive(Deserialize)]
struct Envelope<T> {
    result: T,
}

struct Token {
    value: Arc<str>,
    renew_at: Instant,
}

#[derive(Clone, Copy, Debug)]
pub(super) enum Group {
    Quotes,
    Calendar,
    Sector,
    Stock,
    Chart,
    Index,
    Trends,
    Ranking,
}

pub(super) struct Transport {
    http: Client,
    credentials: Option<(String, String)>,
    token: Mutex<Option<Token>>,
    auth: RateLimit,
    quotes: RateLimit,
    calendar: RateLimit,
    sector: RateLimit,
    stock: RateLimit,
    chart: RateLimit,
    index: RateLimit,
    trends: RateLimit,
    ranking: RateLimit,
    #[cfg(test)]
    base: String,
}

impl Transport {
    pub fn new(http: Client, credentials: Option<(String, String)>) -> Self {
        Self {
            http,
            credentials,
            token: Mutex::new(None),
            auth: RateLimit::new(210),
            quotes: RateLimit::new(70),
            calendar: RateLimit::new(500),
            sector: RateLimit::new(210),
            stock: RateLimit::new(210),
            chart: RateLimit::new(55),
            index: RateLimit::new(210),
            trends: RateLimit::new(105),
            ranking: RateLimit::new(210),
            #[cfg(test)]
            base: BASE.into(),
        }
    }
    fn base(&self) -> &str {
        #[cfg(test)]
        return &self.base;
        #[cfg(not(test))]
        BASE
    }
    pub fn configured(&self) -> bool {
        self.credentials.is_some()
    }

    pub async fn access(&self) -> Result<Arc<str>> {
        let (id, secret) = self.credentials.as_ref().ok_or(Error::MissingKey)?;
        let mut token = self.token.lock().await;
        if let Some(active) = token.as_ref().filter(|t| Instant::now() < t.renew_at) {
            return Ok(active.value.clone());
        }
        self.auth.wait().await;
        let request = self
            .http
            .post(format!("{}/oauth2/token", self.base()))
            .form(&[
                ("grant_type", "client_credentials"),
                ("client_id", id),
                ("client_secret", secret),
            ]);
        let bytes = net::read(request).await.map_err(|e| {
            let reason = if matches!(e, Error::InvalidData) {
                Error::Unauthorized
            } else {
                e
            };
            warn!(?reason, "Toss authentication failed");
            reason
        })?;
        let grant: Grant = serde_json::from_slice(&bytes).map_err(|_| Error::InvalidData)?;
        if grant.access_token.trim().is_empty() || grant.expires_in == 0 {
            return Err(Error::InvalidData);
        }
        let ttl = grant.expires_in.min(86_400);
        let value: Arc<str> = grant.access_token.into();
        *token = Some(Token {
            value: value.clone(),
            renew_at: Instant::now() + Duration::from_secs(ttl - 60.min(ttl / 2)),
        });
        info!("Toss access granted");
        Ok(value)
    }

    pub async fn invalidate(&self, used: &Arc<str>) {
        let mut token = self.token.lock().await;
        if token.as_ref().is_some_and(|t| Arc::ptr_eq(&t.value, used)) {
            *token = None;
        }
    }

    pub async fn get<T: DeserializeOwned>(
        &self,
        group: Group,
        path: &str,
        query: &[(&str, &str)],
    ) -> Result<T> {
        let limit = match group {
            Group::Quotes => &self.quotes,
            Group::Calendar => &self.calendar,
            Group::Sector => &self.sector,
            Group::Stock => &self.stock,
            Group::Chart => &self.chart,
            Group::Index => &self.index,
            Group::Trends => &self.trends,
            Group::Ranking => &self.ranking,
        };
        let mut renewed = false;
        for attempt in 0..3 {
            let token = self.access().await?;
            limit.wait().await;
            let started = Instant::now();
            let response = self
                .http
                .get(format!("{}/api/v1/{path}", self.base()))
                .bearer_auth(&*token)
                .query(query)
                .send()
                .await;
            let mut delay = Duration::from_millis(350 * (attempt + 1));
            let result = match response {
                Ok(res) => {
                    let status = res.status();
                    debug!(
                        ?group,
                        attempt,
                        status = status.as_u16(),
                        elapsed_ms = started.elapsed().as_millis(),
                        "Toss GET"
                    );
                    if status == StatusCode::UNAUTHORIZED && !renewed && attempt < 2 {
                        self.invalidate(&token).await;
                        renewed = true;
                        continue;
                    }
                    if status == StatusCode::TOO_MANY_REQUESTS {
                        let seconds = res
                            .headers()
                            .get("retry-after")
                            .and_then(|v| v.to_str().ok()?.parse::<u64>().ok())
                            .unwrap_or(1);
                        if seconds > 10 {
                            return Err(Error::Limited);
                        }
                        delay = Duration::from_secs(seconds.max(1));
                    }
                    net::response_bytes(res).await
                }
                Err(_) => Err(Error::Unavailable),
            };
            match result {
                Ok(bytes) => {
                    return serde_json::from_slice::<Envelope<T>>(&bytes)
                        .map(|v| v.result)
                        .map_err(|_| Error::InvalidData);
                }
                Err(error @ (Error::Unavailable | Error::Limited)) if attempt < 2 => {
                    warn!(?group, ?error, attempt, "retrying Toss GET");
                    sleep(delay).await;
                }
                Err(error) => return Err(error),
            }
        }
        Err(Error::Unavailable)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::{
        Json, Router,
        http::{HeaderMap, StatusCode},
        routing::{get, post},
    };
    use serde_json::json;
    use std::sync::atomic::{AtomicUsize, Ordering};

    #[tokio::test]
    async fn callers_share_one_grant_and_only_retry_unauthorized_once() {
        let count = Arc::new(AtomicUsize::new(0));
        let grants = count.clone();
        let service = Router::new()
            .route(
                "/oauth2/token",
                post(move |body: String| async move {
                    assert!(body.contains("client_secret=x%26y"));
                    let n = grants.fetch_add(1, Ordering::SeqCst);
                    Json(json!({"access_token":n.to_string(),"expires_in":3600}))
                }),
            )
            .route(
                "/api/v1/prices",
                get(|headers: HeaderMap| async move {
                    if headers["authorization"] != "Bearer 1" {
                        return Err(StatusCode::UNAUTHORIZED);
                    }
                    Ok(Json(json!({"result":123})))
                }),
            )
            .route("/api/v1/blocked", get(|| async { StatusCode::FORBIDDEN }));
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let mut http = Transport::new(Client::new(), Some(("test".to_string(), "x&y".to_string())));
        http.base = format!("http://{}", listener.local_addr().unwrap());
        let task = tokio::spawn(async move { axum::serve(listener, service).await.unwrap() });
        let (first, second) = tokio::join!(http.access(), http.access());
        assert!(Arc::ptr_eq(&first.unwrap(), &second.unwrap()));
        let value: u32 = http.get(Group::Quotes, "prices", &[]).await.unwrap();
        assert_eq!(value, 123);
        assert!(matches!(
            http.get::<u32>(Group::Quotes, "blocked", &[]).await,
            Err(Error::Unauthorized)
        ));
        assert_eq!(count.load(Ordering::SeqCst), 2);
        task.abort();
    }
}
