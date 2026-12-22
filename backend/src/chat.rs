// The browser cannot choose a host, socket path, CLI argument, or upstream headers.
use axum::{
    Json, Router,
    body::{Body, Bytes},
    extract::State,
    http::{HeaderMap, StatusCode, header, uri::Authority},
    response::{IntoResponse, Response},
    routing::{get, post},
};
use serde_json::json;
use std::{path::PathBuf, time::Duration};

#[derive(Clone, Default)]
pub struct Chat(Option<reqwest::Client>);

impl Chat {
    #[cfg(unix)]
    pub fn new(socket: PathBuf) -> Self {
        Self(
            reqwest::Client::builder()
                .unix_socket(socket)
                .no_proxy()
                .redirect(reqwest::redirect::Policy::none())
                .connect_timeout(Duration::from_secs(2))
                .timeout(Duration::from_secs(190))
                .build()
                .ok(),
        )
    }
    #[cfg(not(unix))]
    pub fn new(_: PathBuf) -> Self {
        Self(None)
    }
}

pub fn routes(chat: Chat) -> Router<crate::api::App> {
    Router::new()
        .route("/chat/status", get(status))
        .route("/chat/models", post(|s, h, b| forward(s, h, b, "models")))
        .route("/chat", post(|s, h, b| forward(s, h, b, "turn")))
        .route("/chat/query", post(|s, h, b| forward(s, h, b, "query")))
        .route("/chat/forget", post(|s, h, b| forward(s, h, b, "forget")))
        .with_state(chat)
}

async fn status(State(chat): State<Chat>) -> Response {
    if let Some(client) = chat.0
        && let Ok(res) = client
            .get("http://localhost/health")
            .timeout(Duration::from_secs(2))
            .send()
            .await
        && res.status().is_success()
        && let Ok(body) = res.bytes().await
    {
        return ([(header::CONTENT_TYPE, "application/json")], body).into_response();
    }
    Json(json!({"provider":null})).into_response()
}

fn local_request(headers: &HeaderMap) -> bool {
    let value = |name: &str| headers.get(name).and_then(|v| v.to_str().ok());
    let Some(host) = value("host") else {
        return false;
    };
    host.parse::<Authority>()
        .is_ok_and(|a| matches!(a.host(), "127.0.0.1" | "localhost" | "[::1]"))
        && value("origin").is_none_or(|origin| origin.strip_prefix("http://") == Some(host))
        && value("sec-fetch-site").is_none_or(|site| site == "same-origin")
        && value("x-stockdeck-ai") == Some("1")
        && value("content-type") == Some("application/json")
}

async fn forward(
    State(chat): State<Chat>,
    headers: HeaderMap,
    body: Bytes,
    route: &'static str,
) -> Response {
    if !local_request(&headers) {
        return (
            StatusCode::FORBIDDEN,
            Json(json!({"message":"로컬 StockDeck에서 요청하세요."})),
        )
            .into_response();
    }
    let offline = || {
        (
            StatusCode::SERVICE_UNAVAILABLE,
            Json(json!({"message":"AI 연결이 꺼져 있어요. 호스트에서 npm run ai를 실행하세요."})),
        )
            .into_response()
    };
    let Some(client) = chat.0 else {
        return offline();
    };
    let Ok(res) = client
        .post(format!("http://localhost/{route}"))
        .header(header::CONTENT_TYPE, "application/json")
        .body(body)
        .send()
        .await
    else {
        return offline();
    };
    let status = res.status();
    let stream = futures_util::stream::try_unfold(res, |mut res| async move {
        res.chunk()
            .await
            .map(|chunk| chunk.map(|bytes| (bytes, res)))
    });
    // Gzip buffering would deadlock a turn waiting on a browser-side data lookup.
    let mime = if route == "turn" && status == StatusCode::OK {
        "application/x-ndjson"
    } else {
        "application/json"
    };
    (
        status,
        [
            (header::CONTENT_TYPE, mime),
            (header::CONTENT_ENCODING, "identity"),
        ],
        Body::from_stream(stream),
    )
        .into_response()
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn allows_only_the_local_app() {
        let mut h = HeaderMap::new();
        h.insert("host", "127.0.0.1:4173".parse().unwrap());
        h.insert("content-type", "application/json".parse().unwrap());
        assert!(!local_request(&h));
        h.insert("x-stockdeck-ai", "1".parse().unwrap());
        h.insert("origin", "http://127.0.0.1:4173".parse().unwrap());
        assert!(local_request(&h));
        for (name, value) in [
            ("host", "example.com"),
            ("origin", "http://127.0.0.1:5000"),
            ("sec-fetch-site", "same-site"),
            ("content-type", "text/plain"),
        ] {
            let mut bad = h.clone();
            bad.insert(name, value.parse().unwrap());
            assert!(!local_request(&bad));
        }
    }
}
