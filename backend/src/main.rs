mod analysis;
mod api;
mod benchmarks;
mod chat;
mod config;
mod dart;
mod data_go_kr;
mod dates;
mod db;
mod error;
mod market;
mod market_calendar;
mod market_context;
mod market_moves;
mod market_quality;
mod market_verify;
mod market_weights;
mod migration;
mod net;
mod toss;

use crate::{db::Db, market::Market, net::Provider};
use std::{env, path::Path, time::Duration};
use tokio::net::TcpListener;
use tracing::{info, warn};

#[tokio::main]
async fn main() -> Result<(), Box<dyn std::error::Error>> {
    env::set_current_dir(Path::new(env!("CARGO_MANIFEST_DIR")).parent().unwrap())?;
    let config = config::Config::load()?;
    std::fs::create_dir_all(&config.data_dir)?;
    let _logs = config.start_logging();
    let url = config
        .database_url
        .or_else(|| std::fs::read_to_string("data/postgres.url").ok())
        .ok_or("PostgreSQL 설정이 필요합니다. npm run preview로 실행하세요.")?;
    let path = config.data_dir.join("stockdeck.sqlite3");
    let db = tokio::task::spawn_blocking(move || Db::open(&url, &path))
        .await?
        .map_err(|e| e.message())?;
    if env::args().any(|a| a == "--migrate-only") {
        return Ok(());
    }
    let host = env::var("STOCKDECK_BIND").unwrap_or_else(|_| "127.0.0.1".into());
    let listener = TcpListener::bind((host.as_str(), config.port)).await?;
    let client = reqwest::Client::builder()
        .user_agent(concat!("StockDeck/", env!("CARGO_PKG_VERSION")))
        .https_only(true)
        .redirect(reqwest::redirect::Policy::none())
        .timeout(Duration::from_secs(40))
        .connect_timeout(Duration::from_secs(8))
        .build()
        .map_err(|_| "HTTPS 초기화에 실패했습니다.")?;
    let data_go_kr = Provider::new(client.clone(), "data.go.kr", config.data_go_kr, 350);
    let dart = Provider::new(client.clone(), "OpenDART", config.dart, 200);
    let toss = toss::Toss::new(db.clone(), client, config.toss);
    println!("http://{}/", listener.local_addr()?);
    info!(address=%listener.local_addr()?,data_go_kr=data_go_kr.configured(),opendart=dart.configured(),toss=toss.configured(),"StockDeck ready");
    if !dart.configured() {
        warn!("OPENDART_API_KEY missing")
    }
    let dart = dart::Dart::new(db.clone(), dart);
    let market = Market::new(db.clone(), data_go_kr, config.days);
    market.refresh(None).map_err(|e| e.message())?;
    let streams = toss.clone();
    let app = api::router(api::App {
        chat: chat::Chat::new(config.chat_socket),
        cache: Default::default(),
        db,
        market,
        dart,
        toss,
    });
    axum::serve(listener, app)
        .with_graceful_shutdown(async move {
            shutdown_signal().await;
            streams.stop();
            info!("StockDeck stopping");
        })
        .await?;
    Ok(())
}

async fn shutdown_signal() {
    #[cfg(unix)]
    {
        use tokio::signal::unix::{SignalKind, signal};
        if let Ok(mut terminate) = signal(SignalKind::terminate()) {
            tokio::select! {
                _=terminate.recv()=>(),
                _=tokio::signal::ctrl_c()=>(),
            }
            return;
        }
    }
    let _ = tokio::signal::ctrl_c().await;
}
