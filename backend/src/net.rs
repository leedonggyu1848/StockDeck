use crate::error::{Error, Result};
use reqwest::{Client, RequestBuilder, StatusCode};
use std::{sync::Arc, time::Duration};
use tokio::{
    sync::Mutex,
    time::{Instant, sleep_until},
};
use tracing::{debug, warn};

/// 모든 화면에서 하나의 공급자별 호출 간격을 공유한다.
#[derive(Clone)]
pub struct Provider {
    client: Client,
    key: Option<Arc<str>>,
    name: &'static str,
    limit: Arc<RateLimit>,
}

pub struct RateLimit {
    next: Mutex<Instant>,
    spacing: Duration,
}

impl RateLimit {
    pub fn new(millis: u64) -> Self {
        Self {
            next: Mutex::new(Instant::now()),
            spacing: Duration::from_millis(millis),
        }
    }

    pub async fn wait(&self) {
        let mut next = self.next.lock().await;
        sleep_until(*next).await;
        *next = Instant::now() + self.spacing;
    }
}

impl Provider {
    pub fn new(client: Client, name: &'static str, key: Option<String>, millis: u64) -> Self {
        let key = key
            .map(|k| k.trim().to_owned())
            .filter(|k| !k.is_empty())
            .map(Arc::from);
        Self {
            client,
            key,
            name,
            limit: Arc::new(RateLimit::new(millis)),
        }
    }

    pub fn configured(&self) -> bool {
        self.key.is_some()
    }

    pub async fn get(&self, build: impl Fn(&Client, &str) -> RequestBuilder) -> Result<Vec<u8>> {
        let key = self.key.as_deref().ok_or(Error::MissingKey)?;
        for attempt in 1..=3 {
            self.limit.wait().await;
            let start = Instant::now();
            let response = read(build(&self.client, key)).await;
            debug!(
                provider = self.name,
                elapsed_ms = start.elapsed().as_millis(),
                attempt,
                "upstream request"
            );
            if matches!(response, Err(Error::Unavailable)) && attempt < 3 {
                warn!(provider = self.name, attempt, "retrying upstream request");
                tokio::time::sleep(Duration::from_millis(500 * attempt)).await;
                continue;
            }
            return response;
        }
        Err(Error::Unavailable)
    }
}

pub async fn read(req: RequestBuilder) -> Result<Vec<u8>> {
    response_bytes(req.send().await.map_err(|_| Error::Unavailable)?).await
}

pub async fn response_bytes(mut res: reqwest::Response) -> Result<Vec<u8>> {
    debug!(status = res.status().as_u16(), "upstream response");
    match res.status() {
        StatusCode::OK => {}
        StatusCode::UNAUTHORIZED | StatusCode::FORBIDDEN => return Err(Error::Unauthorized),
        StatusCode::NOT_FOUND => return Err(Error::NotFound),
        StatusCode::TOO_MANY_REQUESTS => return Err(Error::Limited),
        status if status.is_server_error() => return Err(Error::Unavailable),
        _ => return Err(Error::InvalidData),
    }
    let mut bytes = Vec::new();
    while let Some(chunk) = res.chunk().await.map_err(|_| Error::Unavailable)? {
        if bytes.len() + chunk.len() > 32 * 1024 * 1024 {
            return Err(Error::InvalidData);
        }
        bytes.extend_from_slice(&chunk);
    }
    Ok(bytes)
}
