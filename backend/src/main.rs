mod analysis;
mod api;
mod benchmarks;
mod dart;
mod dates;
mod db;
mod error;
mod krx;
mod market;
mod net;

use crate::{db::Db, market::Market, net::Provider};
use std::{env, io::IsTerminal, path::Path, time::Duration};
use tokio::net::TcpListener;
use tracing::{info, warn};

#[tokio::main]
async fn main() -> Result<(), Box<dyn std::error::Error>> {
    env::set_current_dir(Path::new(env!("CARGO_MANIFEST_DIR")).parent().unwrap())?;
    let mut file = String::new();
    if Path::new(".env").is_file() {
        file = std::fs::read_to_string(".env")?;
        file.push('\n');
    }
    let vars = dotenvy::from_read_iter(file.trim_start_matches('\u{feff}').as_bytes())
        .collect::<Result<std::collections::HashMap<_, _>, _>>()
        .map_err(|_| "프로젝트 .env 형식을 확인하세요.")?;
    let config = |name: &str| env::var(name).ok().or_else(|| vars.get(name).cloned());
    tracing_subscriber::fmt()
        .with_ansi(std::io::stdout().is_terminal())
        .with_env_filter(if config("STOCKDECK_LOG").as_deref() == Some("debug") {
            "stockdeck=debug"
        } else {
            "stockdeck=info"
        })
        .with_target(false)
        .init();

    let port = config("STOCKDECK_PORT")
        .unwrap_or_else(|| "4173".into())
        .parse::<u16>()?;
    let days = config("STOCKDECK_HISTORY_DAYS")
        .unwrap_or_else(|| "365".into())
        .parse::<u32>()?;
    if !(7..=3650).contains(&days) {
        return Err("STOCKDECK_HISTORY_DAYS는 7~3650 범위여야 해요.".into());
    }
    let listener = TcpListener::bind(("127.0.0.1", port)).await?;
    std::fs::create_dir_all("data")?;
    let db = Db::open(Path::new("data/stockdeck.sqlite3")).map_err(|e| e.message())?;
    let client = reqwest::Client::builder()
        .user_agent(concat!("StockDeck/", env!("CARGO_PKG_VERSION")))
        .https_only(true)
        .redirect(reqwest::redirect::Policy::none())
        .timeout(Duration::from_secs(40))
        .connect_timeout(Duration::from_secs(8))
        .build()
        .map_err(|_| "HTTPS 초기화에 실패했습니다.")?;
    let krx = Provider::new(client.clone(), "KRX", config("KRX_API_KEY"), 350);
    let dart = Provider::new(client, "OpenDART", config("OPENDART_API_KEY"), 200);
    println!("http://{}/", listener.local_addr()?);
    info!(address=%listener.local_addr()?,krx=krx.configured(),opendart=dart.configured(),"StockDeck ready");
    if !dart.configured() {
        warn!("OPENDART_API_KEY missing")
    }
    let dart = dart::Dart::new(db.clone(), dart);
    let market = Market::new(db.clone(), krx, days);
    market.refresh().map_err(|e| e.message())?;
    let app = api::router(api::App { db, market, dart });
    axum::serve(listener, app)
        .with_graceful_shutdown(async {
            let _ = tokio::signal::ctrl_c().await;
            info!("StockDeck stopping");
        })
        .await?;
    Ok(())
}
