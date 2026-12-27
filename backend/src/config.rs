use std::{collections::HashMap, env, fs, path::PathBuf};
use tracing_appender::rolling::{RollingFileAppender, Rotation};
use tracing_subscriber::fmt::writer::MakeWriterExt;

// 키가 포함되므로 전체 설정을 Debug/Serialize하지 않는다.
pub struct Config {
    pub data_dir: PathBuf,
    pub chat_socket: PathBuf,
    pub database_url: Option<String>,
    pub port: u16,
    pub days: u32,
    pub data_go_kr: Option<String>,
    pub dart: Option<String>,
    pub toss: Option<(String, String)>,
    debug: bool,
}

fn parse_file(mut source: String) -> Result<HashMap<String, String>, &'static str> {
    // 마지막 값 뒤에 공백이 있고 개행이 없는 편집기도 지원한다.
    source.push('\n');
    dotenvy::from_read_iter(source.trim_start_matches('\u{feff}').as_bytes())
        .collect::<Result<HashMap<_, _>, _>>()
        .map_err(|_| "프로젝트 .env 형식을 확인하세요.")
}

impl Config {
    pub fn load() -> Result<Self, &'static str> {
        let vars = match fs::read_to_string(".env") {
            Ok(raw) => parse_file(raw)?,
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => HashMap::new(),
            _ => return Err("프로젝트 .env 파일을 읽을 수 없어요."),
        };
        let get = |name: &str| env::var(name).ok().or_else(|| vars.get(name).cloned());
        let credential = |name| {
            get(name)
                .map(|v| v.trim().to_owned())
                .filter(|v| !v.is_empty())
        };
        let port = get("STOCKDECK_PORT")
            .unwrap_or_else(|| "4173".into())
            .parse()
            .map_err(|_| "STOCKDECK_PORT는 0~65535 범위여야 해요.")?;
        let days = get("STOCKDECK_HISTORY_DAYS")
            .unwrap_or_else(|| "3650".into())
            .parse()
            .ok()
            .filter(|n| (7..=3650).contains(n))
            .ok_or("STOCKDECK_HISTORY_DAYS는 7~3650 범위여야 해요.")?;
        Ok(Self {
            chat_socket: credential("STOCKDECK_AI_SOCKET")
                .unwrap_or_else(|| ".stockdeck-ai/chat.sock".into())
                .into(),
            database_url: credential("STOCKDECK_DATABASE_URL"),
            data_dir: PathBuf::from(
                get("STOCKDECK_DATA_DIR")
                    .filter(|v| !v.is_empty())
                    .unwrap_or_else(|| "data".into()),
            ),
            port,
            days,
            data_go_kr: get("DATA_GO_KR_API_KEY"),
            dart: get("OPENDART_API_KEY"),
            toss: credential("TOSS_CLIENT_ID").zip(credential("TOSS_CLIENT_SECRET")),
            debug: get("STOCKDECK_LOG").as_deref() == Some("debug"),
        })
    }

    pub fn start_logging(&self) -> Option<tracing_appender::non_blocking::WorkerGuard> {
        // 외부 HTTP 라이브러리의 로그에는 인증 URL이 섞일 수 있어 앱 대상만 활성화한다.
        let logger = tracing_subscriber::fmt()
            .with_ansi(false)
            .with_env_filter(if self.debug {
                "stockdeck=debug"
            } else {
                "stockdeck=info"
            })
            .with_target(false);
        let directory = self.data_dir.join("logs");
        if fs::create_dir_all(&directory).is_err() {
            logger.init();
            tracing::warn!("cannot create log directory, using stdout");
            return None;
        }
        let appender = RollingFileAppender::builder()
            .rotation(Rotation::DAILY)
            .filename_prefix("stockdeck")
            .filename_suffix("log")
            .max_log_files(7)
            .build(directory);
        match appender {
            Ok(file) => {
                let (writer, guard) = tracing_appender::non_blocking(file);
                logger.with_writer(std::io::stdout.and(writer)).init();
                Some(guard)
            }
            Err(_) => {
                logger.init();
                tracing::warn!("file logging unavailable, using stdout");
                None
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn handles_final_spaces_and_redacts_invalid_lines() {
        let file = parse_file("\u{feff}# 주석\nKEY=success  ".into()).unwrap();
        assert_eq!(file["KEY"], "success");
        let error = parse_file("KEY=private data".into()).unwrap_err();
        assert!(!error.contains("private"));
    }
}
