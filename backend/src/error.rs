use axum::{
    Json,
    http::StatusCode,
    response::{IntoResponse, Response},
};
use serde::Serialize;
use tracing::{error, warn};

pub type Result<T> = std::result::Result<T, Error>;

// 외부 응답이나 reqwest 오류의 URL에는 인증키가 포함될 수 있다.
// 서버 밖으로 나가는 메시지와 로그 모두 아래 분류만 사용한다.
#[derive(Clone, Copy, Debug, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Error {
    MissingKey,
    Unauthorized,
    Limited,
    Unavailable,
    InvalidData,
    Storage,
    NotFound,
    BadRequest,
    Busy,
    Changed,
    Internal,
}

impl Error {
    pub fn message(self) -> &'static str {
        match self {
            Self::MissingKey => ".env에 API 인증키를 설정한 뒤 서버를 다시 실행하세요.",
            Self::Unauthorized => "인증키와 해당 API 이용 승인을 확인하세요.",
            Self::Limited => "제공처의 요청 한도에 도달했어요. 나중에 다시 시도하세요.",
            Self::Unavailable => "데이터 제공처에 연결할 수 없어요.",
            Self::InvalidData => "제공처 응답 형식이 올바르지 않아요.",
            Self::Storage => "로컬 데이터베이스를 읽거나 쓸 수 없어요.",
            Self::NotFound => "해당 종목의 자료가 없어요.",
            Self::BadRequest => "종목과 기간, 입력 조건을 확인하세요.",
            Self::Busy => "이미 작업 중이에요. 잠시 후 다시 시도하세요.",
            Self::Changed => "저장된 봉이 바뀌었어요. 차트를 새로 불러온 뒤 다시 분석하세요.",
            Self::Internal => "처리 중 문제가 발생했어요.",
        }
    }
}

impl From<rusqlite::Error> for Error {
    fn from(e: rusqlite::Error) -> Self {
        error!(code = ?e.sqlite_error_code(), "sqlite operation failed");
        Self::Storage
    }
}

impl IntoResponse for Error {
    fn into_response(self) -> Response {
        let status = match self {
            Self::BadRequest => StatusCode::BAD_REQUEST,
            Self::NotFound => StatusCode::NOT_FOUND,
            Self::Storage | Self::Internal => StatusCode::INTERNAL_SERVER_ERROR,
            Self::Busy | Self::Changed => StatusCode::CONFLICT,
            Self::MissingKey | Self::Limited => StatusCode::SERVICE_UNAVAILABLE,
            _ => StatusCode::BAD_GATEWAY,
        };
        warn!(error = ?self, "request failed");
        (
            status,
            Json(serde_json::json!({"error": self, "message": self.message()})),
        )
            .into_response()
    }
}
