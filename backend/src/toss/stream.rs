//! 모든 탭에서 시세 전용 웹소켓 하나를 공유한다. 브라우저에는 검증된 체결가와
//! 호가만 SSE로 전달하고, 마지막 구독이 끊기면 외부 연결도 닫는다.
use super::{Transport, check_stock, quotes::Orderbook};
use crate::{
    api::App,
    error::{Error, Result},
    net::RateLimit,
};
use axum::{
    extract::{Query, State},
    response::sse::{Event, KeepAlive, Sse},
};
use futures_util::{SinkExt, Stream, StreamExt, stream};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::{
    collections::{BTreeMap, BTreeSet},
    convert::Infallible,
    sync::Arc,
    time::Duration,
};
use tokio::{
    sync::{broadcast, watch},
    time::{Instant, interval_at, sleep, timeout},
};
use tokio_tungstenite::{
    connect_async,
    tungstenite::{Message, client::IntoClientRequest},
};
use tracing::{info, warn};

type Topics = BTreeMap<String, usize>;
type Updates = broadcast::Sender<Arc<Update>>;

#[derive(Serialize)]
#[serde(rename_all = "camelCase", tag = "kind")]
enum Update {
    State {
        subscribed: Vec<String>,
    },
    Retry,
    Trade {
        code: String,
        price: String,
        timestamp: String,
    },
    Book {
        code: String,
        book: Orderbook,
    },
    Stop,
}

#[derive(Deserialize)]
pub(super) struct Symbols {
    #[serde(default)]
    trade: String,
    #[serde(default)]
    book: String,
}

impl Symbols {
    fn topics(self) -> Result<BTreeSet<String>> {
        let mut topics = BTreeSet::new();
        for (kind, list) in [("trade", self.trade), ("orderbook", self.book)] {
            for code in list.split(',').filter(|s| !s.is_empty()) {
                check_stock(code)?;
                topics.insert(format!("{kind}:kr:{code}"));
            }
        }
        if topics.is_empty() || topics.len() > 100 {
            return Err(Error::BadRequest);
        }
        Ok(topics)
    }
}

struct Lease {
    topics: BTreeSet<String>,
    active: watch::Sender<Topics>,
    rx: broadcast::Receiver<Arc<Update>>,
}

impl Drop for Lease {
    fn drop(&mut self) {
        self.active.send_modify(|active| {
            for topic in &self.topics {
                if let Some(count) = active.get_mut(topic) {
                    *count -= 1;
                    if *count == 0 {
                        active.remove(topic);
                    }
                }
            }
        })
    }
}

#[derive(Clone)]
pub(super) struct Hub {
    topics: watch::Sender<Topics>,
    updates: Updates,
}
impl Hub {
    pub fn new(http: Arc<Transport>) -> Self {
        let (topics, rx) = watch::channel(Topics::new());
        let (updates, _) = broadcast::channel(512);
        if http.configured() {
            tokio::spawn(worker(http, rx, updates.clone()));
        }
        Self { topics, updates }
    }

    pub fn stop(&self) {
        let _ = self.updates.send(Arc::new(Update::Stop));
    }

    fn join(&self, topics: BTreeSet<String>) -> Result<Lease> {
        let rx = self.updates.subscribe();
        let joined = self.topics.send_if_modified(|active| {
            let new = topics.iter().filter(|s| !active.contains_key(*s)).count();
            if active.len() + new > 100 {
                return false;
            }
            for key in &topics {
                *active.entry(key.clone()).or_default() += 1;
            }
            true
        });
        if !joined {
            return Err(Error::Limited);
        }
        Ok(Lease {
            topics,
            rx,
            active: self.topics.clone(),
        })
    }
}

pub(super) async fn subscribe(
    State(app): State<App>,
    Query(symbols): Query<Symbols>,
) -> Result<Sse<impl Stream<Item = std::result::Result<Event, Infallible>>>> {
    let topics = symbols.topics()?;
    if !app.toss.configured() {
        return Err(Error::MissingKey);
    }
    let lease = app.toss.feed.join(topics)?;
    let events = stream::unfold(lease, |mut lease| async move {
        loop {
            let update = match lease.rx.recv().await {
                Err(broadcast::error::RecvError::Closed) => return None,
                Err(broadcast::error::RecvError::Lagged(_)) => Arc::new(Update::Retry),
                Ok(update) => update,
            };
            match &*update {
                Update::Stop => return None,
                Update::Trade { code, .. }
                    if !lease.topics.contains(&format!("trade:kr:{code}")) =>
                {
                    continue;
                }
                Update::Book { code, .. }
                    if !lease.topics.contains(&format!("orderbook:kr:{code}")) =>
                {
                    continue;
                }
                _ => {}
            }
            let event = Event::default().json_data(&*update).ok()?;
            return Some((Ok(event), lease));
        }
    });
    Ok(Sse::new(events).keep_alive(KeepAlive::default()))
}

fn declaration(topics: &Topics) -> Message {
    let mut channels = BTreeMap::<&str, Vec<&str>>::new();
    for topic in topics.keys() {
        if let Some((kind, code)) = topic.rsplit_once(':') {
            channels.entry(kind).or_default().push(code);
        }
    }
    let msg = channels
        .into_iter()
        .map(|(kind, codes)| json!({"type":kind,"codes":codes}))
        .collect::<Vec<_>>();
    Message::text(Value::Array(msg).to_string())
}

fn frame(text: &str) -> Result<Option<Update>> {
    let mut json: Value = serde_json::from_str(text).map_err(|_| Error::InvalidData)?;
    match json["type"].as_str() {
        Some("pong") => Ok(None),
        Some("subscriptions") => {
            let subscribed: Vec<String> = serde_json::from_value(json["subscribed"].take())
                .map_err(|_| Error::InvalidData)?;
            let rejected = json["rejected"].as_array().map_or(0, Vec::len);
            info!(active = subscribed.len(), rejected, "Toss subscriptions");
            Ok(Some(Update::State { subscribed }))
        }
        Some("message") => {
            let topic = json["topic"].as_str().ok_or(Error::InvalidData)?;
            let (kind, symbol) = topic.rsplit_once(':').ok_or(Error::InvalidData)?;
            check_stock(symbol)?;
            let code = symbol.to_owned();
            match kind {
                "trade:kr" => {
                    let data = &json["data"];
                    let price = data["price"].as_str().ok_or(Error::InvalidData)?;
                    let timestamp = data["timestamp"].as_str().ok_or(Error::InvalidData)?;
                    Ok(Some(Update::Trade {
                        code,
                        price: price.to_owned(),
                        timestamp: timestamp.to_owned(),
                    }))
                }
                "orderbook:kr" => {
                    let book = serde_json::from_value(json["data"].take())
                        .map_err(|_| Error::InvalidData)?;
                    Ok(Some(Update::Book { code, book }))
                }
                _ => Ok(None),
            }
        }
        Some("error") if json["error"]["code"] == "auth-revoked" => Err(Error::Unauthorized),
        Some("error") => Err(Error::Unavailable),
        _ => Ok(None),
    }
}

async fn worker(http: Arc<Transport>, mut topics: watch::Receiver<Topics>, updates: Updates) {
    let mut delay = 1;
    loop {
        if topics.wait_for(|active| !active.is_empty()).await.is_err() {
            return;
        }
        let start = Instant::now();
        if let Err(reason) = session(&http, &mut topics, &updates).await {
            if start.elapsed().as_secs() > 60 {
                delay = 1;
            }
            warn!(?reason, delay, "Toss stream interrupted");
            let _ = updates.send(Arc::new(Update::Retry));
            sleep(Duration::from_secs(delay)).await;
            delay = (delay * 2).min(60);
        } else {
            delay = 1;
        }
    }
}

async fn session(
    http: &Transport,
    topics: &mut watch::Receiver<Topics>,
    updates: &Updates,
) -> Result<()> {
    let token = http.access().await?;
    let mut request = "wss://openapi-ws.tossinvest.com/ws/v1"
        .into_client_request()
        .map_err(|_| Error::Internal)?;
    let mut auth = axum::http::HeaderValue::from_str(&format!("Bearer {token}"))
        .map_err(|_| Error::Unauthorized)?;
    auth.set_sensitive(true);
    request.headers_mut().insert("Authorization", auth);
    let socket = timeout(Duration::from_secs(10), connect_async(request))
        .await
        .map_err(|_| Error::Unavailable)?;
    let (mut ws, _) = match socket {
        Ok(res) => res,
        Err(tokio_tungstenite::tungstenite::Error::Http(response)) if response.status() == 401 => {
            http.invalidate(&token).await;
            return Err(Error::Unauthorized);
        }
        _ => return Err(Error::Unavailable),
    };
    let keep = Duration::from_secs(60);
    let mut heartbeat = interval_at(Instant::now() + keep, keep);
    let rate = RateLimit::new(220);
    let mut declare = true;
    let mut last = Instant::now();
    loop {
        if declare {
            rate.wait().await;
            let message = {
                let active = topics.borrow_and_update();
                if active.is_empty() {
                    return Ok(());
                }
                declaration(&active)
            };
            ws.send(message).await.map_err(|_| Error::Unavailable)?;
            declare = false;
        }
        tokio::select! {
            changed=topics.changed()=>{
                if changed.is_err(){return Ok(())}
                declare=true;
            },
            _=heartbeat.tick()=>{
                if last.elapsed()>Duration::from_secs(100){return Err(Error::Unavailable)}
                ws.send(Message::text("PING")).await.map_err(|_|Error::Unavailable)?;
            },
            msg=ws.next()=>{
                match msg{
                    Some(Ok(Message::Text(v)))=>{
                        last=Instant::now();
                        match frame(v.as_str()){
                            Ok(Some(event))=>{let _=updates.send(Arc::new(event));}
                            Ok(None)=>{}
                            Err(Error::Unauthorized)=>{
                                http.invalidate(&token).await;
                                return Err(Error::Unauthorized)
                            }
                            Err(e)=>return Err(e),
                        }
                    }
                    Some(Ok(Message::Close(_)))|Some(Err(_))|None=>return Err(Error::Unavailable),
                    _=>{}
                }
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn validates_symbols_and_releases_shared_subscriptions() {
        let hub = Hub::new(Arc::new(Transport::new(reqwest::Client::new(), None)));
        let topics = Symbols {
            trade: "005930,005930".into(),
            book: "005930".into(),
        }
        .topics()
        .unwrap();
        assert_eq!(topics.len(), 2);
        assert!(
            Symbols {
                trade: "personal:order".into(),
                book: "".into()
            }
            .topics()
            .is_err()
        );
        let a = hub.join(topics.clone()).unwrap();
        let b = hub.join(topics).unwrap();
        assert_eq!(hub.topics.borrow()["trade:kr:005930"], 2);
        drop(a);
        assert_eq!(hub.topics.borrow()["trade:kr:005930"], 1);
        assert!(
            declaration(&hub.topics.borrow())
                .into_text()
                .unwrap()
                .contains("orderbook:kr")
        );
        drop(b);
        assert!(hub.topics.borrow().is_empty());
    }
    #[test]
    fn only_passes_public_quote_fields_to_browser() {
        let trade = r#"{"type":"message","topic":"trade:kr:005930","data":{"price":"21800","timestamp":"2026-12-21T09:15:00+09:00","ignored":"secret"}}"#;
        let event = frame(trade).unwrap().unwrap();
        let result = serde_json::to_string(&event).unwrap();
        assert!(result.contains("21800") && !result.contains("secret"));
        assert!(frame(r#"{"type":"pong"}"#).unwrap().is_none());
        assert!(matches!(
            frame(r#"{"type":"error","error":{"code":"auth-revoked"}}"#),
            Err(Error::Unauthorized)
        ));
    }
}
