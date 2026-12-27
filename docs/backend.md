# StockDeck 로컬 서버

[실행 방법](../README.md#실행하기) · [차트 계산 기준](chart.md#6-비교-통계-백테스트와-검색) · [서버 코드](../backend/src)

## 설정

프로젝트 루트의 `.env`와 프로세스 환경 변수를 읽습니다. 같은 항목이 있으면 프로세스 환경 변수가 우선합니다. 수정 후 서버를 재시작합니다.

| 변수 | 기본값 | 용도 |
|---|---|---|
| `DATA_GO_KR_API_KEY` | 없음 | 공공데이터포털 금융위원회_주식시세정보 일반 인증키(Decoding 또는 Encoding) |
| `OPENDART_API_KEY` | 없음 | 기업 개요, 공시, 연간·분기 재무제표 인증 |
| `TOSS_CLIENT_ID` | 없음 | 토스증권 Open API 클라이언트 ID |
| `TOSS_CLIENT_SECRET` | 없음 | 같은 클라이언트의 비밀 키. ID와 함께 설정한 경우에만 토스증권 기능을 엽니다. |
| `STOCKDECK_HISTORY_DAYS` | `3650` | 실행 시 과거 며칠까지 확인할지 지정합니다. 한국 날짜 기준 오늘을 포함한 7~3650일입니다. |
| `STOCKDECK_PORT` | `4173` | 릴리스 서버 포트입니다. 0이면 빈 포트를 배정합니다. 개발용 서버는 항상 빈 포트를 씁니다. |
| `STOCKDECK_DATA_DIR` | `data` | 기존 SQLite 파일을 찾고 로그를 기록합니다. 상대 경로의 기준은 프로젝트 루트입니다. |
| `STOCKDECK_DATABASE_URL` | 로컬 Docker 자동 구성 | 직접 운영하는 로컬 PostgreSQL의 전용 데이터베이스 연결 URL |
| `STOCKDECK_AI_SOCKET` | `.stockdeck-ai/chat.sock` | [호스트 AI 연결](ai.md) 전용 Unix 소켓 경로입니다. Compose에서는 `/run/stockdeck-ai/chat.sock`을 사용합니다. |
| `STOCKDECK_LOG` | `info` | `debug`에서 외부 호출 시간, 캐시 적중과 날짜별 처리 내역을 추가합니다. |

서버는 로컬 사용을 전제로 합니다. UI는 동일 출처의 `/api/v1`을 사용합니다. Rust가 공공데이터포털·OpenDART·토스증권의 HTTPS API에 요청하고 토스증권 실시간 시세는 WSS로 받습니다. 주문이나 계좌 조회는 하지 않습니다. 화면에서 공시 원문을 누르면 브라우저가 DART를 새 탭에서 엽니다. 인증키를 브라우저 환경 변수, 경로, 테스트용 응답에 넣지 마세요.

## PostgreSQL 시작과 이관

Compose는 `./data`와 `stockdeck-pg17` 볼륨을 사용합니다. 앱은 컨테이너 내부에서 `0.0.0.0:4173`으로 대기하며 호스트에는 `127.0.0.1`로만 공개합니다. `STOCKDECK_PORT`로 호스트 포트를 바꿀 수 있습니다. `STOCKDECK_DATABASE_URL`과 `STOCKDECK_DATA_DIR`의 사용자 설정은 로컬 실행에만 적용됩니다.

기존 단독 컨테이너에서 처음 전환할 때만 로컬 앱을 종료하고 아래 명령을 실행하세요. 기존 볼륨과 `data/postgres.password`가 그대로 필요합니다. 이미 Compose로 전환했다면 이 단계는 건너뜁니다.

```sh
docker stop stockdeck-postgres
docker rename stockdeck-postgres stockdeck-postgres-precompose
docker compose up -d
```

이전 컨테이너와 Compose DB는 같은 볼륨을 쓰므로 동시에 실행하지 마세요. Compose 외부에서 생성한 볼륨이라는 경고가 표시될 수 있습니다.

`npm run dev`와 `npm run preview`는 연결 URL이 없으면 같은 Compose DB를 시작하고 127.0.0.1의 임의 포트로 접속합니다. `data/postgres.password`와 `data/postgres.url`은 비밀값이므로 공유하지 마세요. 로컬 앱을 종료한 뒤 DB도 정지하려면 `docker compose stop db`를 실행하세요.

직접 연결할 때는 전용 DB를 만들고 스키마 생성 권한을 가진 계정으로 `STOCKDECK_DATABASE_URL`을 지정하세요. 현재 클라이언트는 TLS를 사용하지 않으므로 로컬 연결용입니다. `STOCKDECK_DATA_DIR` 변경만으로 PostgreSQL 저장소가 바뀌지 않습니다.

기존 앱을 종료한 뒤 최초 실행하세요. 서버가 `stockdeck` 스키마를 만들고 지정된 데이터 폴더의 `stockdeck.sqlite3`를 읽기 전용으로 열어 6개 테이블을 한 트랜잭션으로 복사합니다. 가져오기 실패 시 롤백합니다. 원본이 없어도 초기화가 완료되면 같은 스키마에서 다시 가져오지 않습니다. DB가 준비된 상태에서 외부 시세 요청 없이 초기화만 하려면 `cargo run --locked --manifest-path backend/Cargo.toml --release -- --migrate-only`를 사용하세요.

기본 DB 백업은 아래처럼 생성합니다. 복원할 때는 비어 있는 별도 데이터베이스에 `pg_restore --no-owner`로 복원하고 연결 URL을 변경하세요. 백업에는 시세와 회사정보 캐시가 포함됩니다.

```sh
docker exec stockdeck-postgres pg_dump -U stockdeck -Fc -n stockdeck stockdeck > "stockdeck-$(date +%Y%m%d-%H%M%S).dump"
```

서버는 연결을 최대 8개까지 공유합니다. KRX 시세 저장 시 종목 목록과 전 종목 검색용 거래일별 종가·거래량 배열도 함께 갱신합니다. 조회 캐시는 앱의 저장 트랜잭션이 갱신하는 버전을 확인합니다. 직접 SQL로 시세를 수정하면 파생 자료와 버전이 일치하지 않을 수 있습니다. 데이터 관리 화면에서 갱신하세요. 상태 화면의 DB 용량은 PostgreSQL 데이터베이스 전체 크기입니다.

## 데이터가 화면에 들어오는 과정

### KRX 기본 시세

1. [시세 수집기](../backend/src/market.rs)는 한국 날짜 기준으로 2020년 1월 2일부터 어제까지의 평일 중 설정 기간에 속한 날짜를 최신순으로 확인합니다. [공공데이터포털 어댑터](../backend/src/data_go_kr.rs)는 `GetStockSecuritiesInfoService_V3/getStockPriceInfo_V3`에 `basDt`를 지정해 XML로 조회합니다. 페이지당 최대 10,000건을 요청하며 전체 건수와 중복을 검사한 뒤 코넥스를 제외합니다. 한 시장만 비어 있거나 기준일·종목코드·필수 숫자가 잘못되면 그날의 저장을 중단합니다. 거래량이 있는 종목은 시가와 종가가 양수인 저가·고가 사이에 있는지 검사합니다. 종가와 거래량은 제공되지만 시가·고가·저가가 모두 0인 행은 원본에 남기고 일봉과 패턴에서 제외합니다.
2. [PostgreSQL](../backend/src/schema.sql)에 두 시장의 시세와 동일가중 평균 수익률을 하루 단위로 함께 커밋합니다. 양쪽 모두 비어 있는 최근 날짜는 15분 동안 재요청을 건너뜁니다. 해당 날짜로부터 7일 이상 지난 시점에 확인한 빈 응답은 휴장으로 저장합니다. 주말은 요청하지 않습니다.
3. 앱을 열면 최신 거래일 종목과 저장 기간을 가져옵니다. 저장한 탭에서만 필요한 과거 종목은 마지막으로 받은 날짜를 함께 복원합니다. 검색과 전체 종목 패턴 분석은 최신 거래일 목록 기준입니다. 시가·고가·저가·종가·거래량 중 하나라도 0인 날은 매매 가능한 봉에서 제외합니다.

[금융위원회_주식시세정보](https://www.data.go.kr/data/15094808/openapi.do)는 다음 영업일 오후 1시 이후에 비수정 시세를 공개합니다. 서버는 인증키를 URL 인코딩해 전송합니다. 포털에서 인코딩된 값을 복사한 경우 퍼센트 인코딩을 한 번 풀어 중복을 피하고, 원문에 있는 `+`는 그대로 유지합니다. 최신 종목에 공표 등락률을 표시하고 시가총액과 거래대금 순위는 시장별로 계산합니다. 새 응답에 없는 코스닥 소속부는 비워 둡니다. 기존 DB의 시세와 종목 정보는 그대로 읽을 수 있습니다. 지수와 상장 세부 정보, 투자자별 매매는 토스증권에서 받습니다.

지표 추이의 시장 시총 순위는 표시 기간에 전년 비교용 374일을 더해 읽고, 이미 조회한 범위 안에서는 같은 결과를 재사용합니다. 서버는 시작할 때 `prices(day, market, cap)` 인덱스가 없으면 만듭니다. 기존 DB의 첫 시작 시 빌드 시간과 저장 공간이 추가로 필요합니다.

### 시장 집계와 기준가

- 종목 목록의 기준일과 종목별 시세, 시장 달력, 최근 시세 집계는 각각 하나의 읽기 전용 트랜잭션에서 조회합니다. 수집이 진행되더라도 한 응답 안의 여러 질의가 같은 DB 시점을 사용합니다. 여러 API 요청에 걸쳐 같은 시점을 보장하지는 않습니다.
- [시장 달력](../backend/src/market_calendar.rs)은 거래량이 양수인 종목을 날짜·시장별로 집계합니다. 공표 등락률이 있는 최신일은 해당 값을, 과거일은 전일 대비 금액을 `종가 − 전일 대비 금액`으로 나눠 백분율로 환산한 값을 씁니다. 소수점 둘째 자리 반올림을 기준으로 상승·보합·하락을 분류합니다. 기준가가 유효하지 않은 행은 종목 수에서 제외하되 거래대금에는 포함합니다.
- [최근 시세](../backend/src/market_context.rs)의 `days`는 최신순 최대 80거래일입니다. 최근 60일의 첫날에도 직전 20일 거래대금 평균을 계산할 수 있습니다. 조회 기록이 없는 평일을 만나면 그 날짜를 `missingWeekday`에 담고 그 이후의 연속된 구간만 비교합니다. 주말과 확인 결과가 0건인 날은 건너뜁니다. 개별 종목의 `activity`는 기준일을 포함한 최대 61일을 사용합니다. 비교일 종가와 중간 날짜의 가격·기준가가 있어야 기간 변동률을 계산합니다. 중간의 무거래일에 공표 가격이 있으면 반영합니다.
- `trend20Bps`는 20거래일 전을 0으로 둔 누적 등락률 21개입니다. 시간순이며 1단위가 0.01%p입니다. 거래 일봉이 하나라도 비면 생략합니다. 직전 20일의 거래량 평균과 고가·저가는 기준가가 달라지는 구간에서 비웁니다. 원화 거래대금 평균은 거래가 매일 있었다면 표시합니다.
- [시장 평균](../backend/src/market_weights.rs)은 연속된 거래일을 최대 61일 조회해 60쌍을 만듭니다. 당일 거래량과 기준가가 양수이고 같은 시장에서 전일 시총이 양수인 종목의 등락률을 전일 시총 비중과 균등 비중으로 각각 집계합니다. `points`의 `market: null`은 두 시장의 대상 종목을 모두 합쳐 다시 계산한 값입니다. 프런트엔드는 [일별 평균](../src/market/weightHistory.ts)을 복리로 연결하고, 개별 날짜를 열면 두 거래일의 시세로 산출한 [종목별 기여도](../src/market/contributions.ts)와 평균·종목 수가 일치하는지 검사합니다.
- 개별 [기간 비교](../src/market/periodComparison.ts)와 [공시 전후](../src/company/filingPrices.ts)는 `sessions`와 KRX 일봉을 날짜별로 맞춥니다. 비교 구간의 평일이 미확인이거나 종목의 거래 일봉이 없으면 해당 구간의 값을 비웁니다. [계산 예시](market.md#숫자가-다를-때-확인할-순서)를 참고하세요.

### 저장 시세 검사

**데이터 관리 → 저장 시세 검사** 또는 실행 중인 서버에 `npm run data:check`를 사용합니다. `npm run data:check -- --json --port 4173`은 같은 결과를 JSON으로 출력합니다. 종료 코드는 0이 일치, 1이 추가 확인 필요 또는 시세 없음, 2가 포트·접속·요청 실패입니다.

서버는 [읽기 전용 트랜잭션](../backend/src/market_quality.rs) 하나에서 검사 시작 시점의 저장 자료를 확인합니다. 외부 시세를 다시 요청하지 않으며 동시에 여러 검사를 요청하면 한 번에 하나씩 실행합니다.

- [날짜별 대조](../backend/src/market_quality.sql)는 수집 기록과 원본 건수, 유효 일봉과 패턴용 종목 수, 두 시장 존재 여부, 가격 범위와 음수 값을 확인합니다. 미거래와 시가·고가·저가 미제공은 별도 집계합니다.
- 저장 범위 안에서 조회 기록이 없는 평일과 조회 결과가 0건인 날을 구분합니다. 범위 바깥의 날짜는 판정하지 않습니다. 모든 종목의 최신 거래일 등락률 중 거래량이 양수인 행을 종가·전일 대비 금액으로 검산합니다. 공표 등락률이 보관되지 않은 과거일은 대상에서 제외합니다.
- 검사에 통과해도 최신 영업일 자료가 모두 공개됐다는 보장은 없습니다. 실제 거래일과 마지막 조회일을 별도로 확인하세요.

### 토스증권 통합 시세

- [인증 처리](../backend/src/toss/client.rs)는 `client_credentials`로 토큰을 받아 서버 메모리에만 보관합니다. HTTP와 웹소켓이 토큰을 공유합니다. 401 응답을 받으면 같은 토큰을 무효화하고 한 번만 재발급을 시도합니다. GET 요청은 API 그룹별로 간격을 두고, 일시적인 통신 장애와 한도 초과에 최대 3회 시도합니다. [공식 REST 명세](https://openapi.tossinvest.com/openapi-docs/latest/openapi.json)와 [인증·시세 FAQ](https://openapi.tossinvest.com/openapi-docs/faq.md)를 참고하세요.
- [실시간 시세](../backend/src/toss/stream.rs)는 [웹소켓 명세](https://openapi.tossinvest.com/openapi-docs/latest/asyncapi.json)에 따라 서버에서 연결 하나를 공유합니다. 중복을 제외한 종목별 체결·호가 주제 합계는 최대 100개입니다. 브라우저에는 구독한 시세와 연결 상태를 SSE로 전송하고 마지막 구독이 사라지면 연결을 닫습니다. 브라우저는 처음에 REST로 조회하고 실시간 구독이 끊기면 화면이 보이는 동안 15초 간격으로 다시 조회합니다.
- [시세 저장](../backend/src/toss/series.rs)은 종목·날짜·분봉 여부·수정 여부로 구분합니다. 한국 날짜 경계로 페이지를 이어 붙입니다. 1분봉의 종료 시각을 시작 시각으로 변환하고 미체결 채움 봉과 진행 중인 1분봉을 제외합니다. 통합 시세에는 NXT 거래가 포함될 수 있습니다. KRX 거래대금과 시가총액은 같은 날짜의 종목 일봉에만 별도 필드로 붙입니다.
- [수급](../backend/src/toss/flows.rs)은 투자자, 프로그램, 공매도, 신용, 대차 데이터를 기준일별로 합칩니다. 일부 조회에 실패하면 나머지 자료와 함께 `warnings`와 실패한 종류를 담은 `failedKinds`를 반환합니다. 종목 매매는 주, 시장 매매는 원, `shortAmount`와 `loan`은 억 원 단위입니다. 자료별 발표 시각이 다르므로 비어 있는 값은 0으로 채우지 않습니다.

### OpenDART 기업 자료

[기업 조회](../backend/src/dart/mod.rs)는 `corpCode.xml`을 통해 종목코드를 고유번호로 변환합니다. 기업 개요는 `company.json`에서 가져옵니다. [공시검색](https://opendart.fss.or.kr/guide/detail.do?apiGrpCd=DS001&apiId=2019001)은 `list.json`의 첫 100건을 먼저 보여 줍니다. 전체 목록이 필요하면 페이지를 이어서 요청하고 총 건수와 접수번호 중복을 검사합니다.

[단일회사 전체 재무제표](https://opendart.fss.or.kr/guide/detail.do?apiGrpCd=DS003&apiId=2019020)는 `fnlttSinglAcntAll.json`의 연결재무제표를 먼저 조회하고, 없으면 별도재무제표를 조회합니다. 2015년부터 전년도까지의 사업보고서(`11011`)에 주식 수(`stockTotqySttus.json`)와 배당금(`alotMatter.json`)을 결합합니다. [분기 조회](../backend/src/dart/quarters.rs)는 2015년부터 올해까지의 1분기·반기·3분기 보고서(`11013`, `11012`, `11014`)에서 각각 3개월 금액을 읽습니다. 4분기는 같은 연도와 연결·별도 기준의 연간 금액에서 3분기 누적 금액을 차감합니다.

2015년 이전의 [연간 손익](../backend/src/dart/archive.rs)은 1999년 이후 접수된 최종 사업보고서 목록에서 원문(`document.xml`)을 조회합니다. 표지의 사업연도·기수와 요약재무정보 첫 열의 기수, 원화 단위를 확인한 경우에만 매출액·영업이익·순이익·영업이익률을 표시합니다. 원문이 손상됐거나 형식이 다른 보고서는 빠질 수 있습니다. 당시 공시 기준과 정정 접수일을 따르며, 이전 연도의 비교 수치를 당기 실적으로 대체하지 않습니다. 추출 결과는 30일간 캐시합니다.

[재무 지표](../backend/src/dart/financials.rs)의 매출·영업이익·순이익은 억 원, 주당 값은 원, 이익률은 % 단위입니다. PER과 PBR은 기준일 종가와 당시 접수된 최근 연간 EPS·BPS로 계산합니다. BPS는 기말 자본을 자기주식을 제외한 유통주식 총수로 나눕니다. ROE는 순이익을 기초·기말 평균 자본으로 나눕니다. 지배기업 소유주 지분이 있으면 해당 지분과 순이익을 사용합니다. 누락된 값과 원화 이외의 계정은 비웁니다. 정정 전 공시의 모든 과거 버전을 보관하지는 않습니다.

### 저장한 응답의 재사용

| 자료 | 서버에서 다시 확인하는 기준 |
|---|---|
| 토스증권 시세 | 당일 또는 장 마감 전 저장분은 30초, 당일 1분봉은 분이 바뀌면 재확인합니다. 과거 수정주가는 24시간, 원주가는 7일입니다. |
| 토스증권 수급·일정·섹터 | 순매수·순매도 순위는 1분, 최근 수급은 5분, 과거 수급과 섹터는 24시간, 거래 일정과 상장 정보는 1시간입니다. |
| OpenDART | 기업 개요와 최근 1년·올해 공시는 1시간, 고유번호·과거 연도 공시·연간 및 분기 자료는 24시간입니다. 갱신 실패 시 저장된 응답이 있으면 경고와 저장 시각을 함께 반환합니다. |

위 시간은 다음 요청에서 저장된 응답을 재사용할지 판단하는 기준입니다. 브라우저는 열린 창끼리 조회 결과를 공유합니다. 새 자료를 확인하려면 해당 항목을 다시 조회하거나 페이지를 새로 고칩니다.

## API

기본 경로는 `http://127.0.0.1:4173/api/v1`입니다. 종목코드는 영문 대문자와 숫자로 이뤄진 6자리 문자열입니다. 조회 경계 `oldest`와 `latest`는 양 끝을 포함하며 한국 시간 오전 9시의 Unix 밀리초입니다. 분봉의 `time`은 실제 시작 시각의 Unix 밀리초, 캐시 저장 시각 `updated`는 Unix 초입니다.

| 요청 | 주요 입력과 결과 |
|---|---|
| `GET /status` | 최초·최근 거래일, 저장 일수와 DB 바이트 수, 동기화 진행 상황, OpenDART와 토스증권 인증 정보 설정 여부(`dartConfigured`, `tossConfigured`) |
| `GET /market/quality` | 전체 저장 내역의 날짜별 이상, 미확인 평일, 일봉 제외 내역과 최근 등락률 검산 결과 |
| `GET /market/calendar?oldest=…&latest=…` | 지정 기간의 거래일별·시장별 상승·보합·하락 수와 거래대금(원). 날짜·시장 오름차순 |
| `GET /market/weights?oldest=…&latest=…` | 최근 최대 61거래일(`days`, 최신순)과 전체·KOSPI·KOSDAQ별 하루 시총 가중·단순 평균 등락률(%, `points`). 중간에 미확인 평일이 있으면 `missingWeekday` 포함 |
| `GET /market/moves?oldest=…&latest=…` | 최대 60거래일(`days`, 최신순)과 코드·시장별 `rows[].bps`(0.01%p 단위). `null`은 해당 시장에 시세 없음, `idle`은 미거래, `unknown`은 등락률 미제공. `publishedDay`는 공표 등락률 기준일, `missingWeekday`는 비교를 멈춘 미확인 평일 |
| `GET /market/sessions` | 확인한 날짜별 기준 시각, 종목 수와 마지막 확인 시각(밀리초). 0건은 미공개 또는 휴장입니다. |
| `GET /market/day/{day}` | 해당 거래일(밀리초)의 종목·종가·거래량·시장별 순위. 종가와 전일 대비 금액으로 등락률을 계산하며 기준 가격이 0 이하면 비워 둡니다. |
| `GET /market/context?oldest=…&latest=…` | 최근 최대 80거래일과 시장별 집계, 종목별 5·20·60거래일 전 종가·누적 등락률, 기준가 변경, 직전 20일 평균 거래량·거래대금, 고가·저가와 추세선 |
| `GET /market` | `status`, 최신 종목 `listings`, 복원용 과거 종목 `archive`. 시가총액 `capitalization`은 억 원 단위 |
| `POST /sync?days=365` | 한 번에 하나의 수집 작업을 시작합니다. 기간을 생략하면 서버 기본값을 사용합니다. |
| `POST /sync/stop` | 현재 날짜의 처리가 끝난 뒤 중지합니다. 두 수집 API 모두 접수 시 202를 반환합니다. |
| `GET /stocks/{code}/candles` | `oldest`, `latest` 쿼리 범위에 포함된 일봉을 오래된 순으로 반환합니다. 가격, 거래대금과 봉 시가총액 `cap`은 원 단위입니다. `reference`는 종가에서 전일 대비 금액을 뺀 등락 기준가입니다. |
| `GET /stocks/{code}/non-bar-prices?oldest=…&latest=…` | 일봉에서 빠진 미거래일이나 가격 범위가 없는 날 중 종가와 등락 기준가가 모두 양수인 날짜의 `time`, `close`, `reference`를 반환합니다. 기간 등락률의 중간 날짜만 연결할 수 있습니다. |
| `GET /stocks/{code}/capital-ranks` | `oldest`와 `latest`를 함께 지정하면 양 끝을 포함한 거래일별 시장 시총 순위를 반환합니다. 둘 다 생략하면 전체 이력을 반환합니다. 같은 시장에서 시총이 더 큰 종목 수에 1을 더해 동순위를 유지합니다. |
| `GET /benchmarks` | 동일한 범위의 코스피·코스닥 자체 동일가중선. 첫날은 각각 1,000입니다. |
| `GET /calendar` | 오늘의 KRX·NXT 통합 거래 시간, 이전·다음 영업일과 휴장 여부 |
| `GET /series/{symbol}` | 종목코드 또는 `KOSPI`, `KOSDAQ`. `oldest`, `latest`, `minute`, `adjusted`로 조회합니다. `cached=true`일 때만 최대 28일의 분봉을 캐시에서 조회하고 미스 시 JSON `null`을 반환합니다. 일반 요청당 1분봉은 7일, 일봉은 3,660일 이내입니다. 일봉에 `oldest=0&history=true`를 지정하면 `latest`까지 확인한 전체 이력을 반환합니다. 서버는 처음 체결하기 전까지 확인한 빈 기간과 거래일별 캐시를 재사용합니다. 지수에는 수정주가를 적용하지 않습니다. |
| `POST /series/daily` | 일괄 검사와 포트폴리오용 통합 일봉입니다. `codes`에 서로 다른 종목을 최대 12개, `adjusted`, `from`, `latest`와 실제 선행 봉 수 `warmup`을 지정합니다. `warmup`이 `null`이면 과거 전체를 포함합니다. 종목별로 `bars` 또는 `error`를 돌려줍니다. |
| `GET /stream?trade=005930,000660&book=005930` | SSE 체결·호가 구독. `trade`와 `book` 중 하나만 지정할 수도 있습니다. |
| `GET /stocks/{code}/price`, `GET /stocks/{code}/orderbook` | 종목별 최근 체결가와 체결 시각, 매수·매도 단계별 호가 및 잔량을 각각 조회합니다. |
| `GET /stocks/{code}/info`, `GET /stocks/{code}/limits`, `GET /stocks/{code}/warnings` | 종목별 상장 정보·거래 상태, 가격 상하한, 조회 시점의 유의사항을 각각 반환합니다. |
| `GET /stocks/{code}/flows` | 양 끝을 포함해 최대 3,660일인 `oldest`, `latest` 범위의 일별 `records`, 최근 종목 매매 `investors`, 부분 오류 `warnings`와 `failedKinds`를 반환합니다. 선택적 `kinds`는 investor, program, short, credit, lending 중 원하는 값을 쉼표로 구분합니다. |
| `GET /markets/{market}/investors` | `KOSPI` 또는 `KOSDAQ`의 최근 최대 20거래일 투자자별 매수·매도·순매수 금액 |
| `GET /rankings/investors` | 국내 투자자별 최신 순매수·순매도 각각 상위 최대 100개를 기준 시각 `rankedAt`과 함께 조회합니다. 양쪽 모두 `amount`는 원 단위의 양수 문자열입니다. |
| `GET /sectors`, `GET /sectors/{id}/benchmark` | 섹터 목록과 선택한 섹터의 현재 국내 종목 목록 및 `oldest`~`latest` 구간의 KRX 자체 동일가중선 |
| `GET /stocks/{code}/company` | `updated`, `warning`, `data`에 담긴 기업 기본정보와 최근 1년 공시 첫 100건, 전체 건수 |
| `GET /stocks/{code}/filings` | 최근 1년 전체 공시. `year`로 1999년부터 올해까지 한 해를 지정할 수 있습니다. |
| `GET /stocks/{code}/financials` | 연간 재무 자료와 접수번호. `?year=2025`처럼 2015년부터 전년도까지의 사업연도를 한 번에 하나씩 조회할 수 있습니다. |
| `GET /stocks/{code}/quarters` | 사업연도·분기별 매출액, 영업이익, 순이익, 영업이익률, 연결 여부와 접수번호 |
| `POST /backtest` | 구간, 매수·매도 수식 트리, 편도 비용을 받아 전략·단순 보유의 수익률, 최대 낙폭, 평가액과 체결 내역을 반환합니다. `preview: true`이면 긴 그래프만 최대 802점으로 줄이고 원래 인덱스 `positions`를 포함합니다. 지표와 체결은 전체 봉으로 계산합니다. |
| `POST /patterns` | 구간과 검색 범위, 거래량 가중치, 이후 봉 수에 따라 최대 30건의 유사 구간을 반환합니다. |
| `GET /chat/status` | 호스트 연결의 `provider`를 반환합니다. 꺼져 있으면 `null`입니다. |
| `POST /chat/models` | `provider`가 현재 연결과 일치하면 모델별 `id`, `name`과 선택 사항인 `efforts`(지원 추론 강도), `isDefault`(기본 모델 여부)를 배열로 반환합니다. |
| `POST /chat` | `provider`, `session`, `question`, `context`와 선택 사항인 `model` ID, `effort`(모델 지정 시), `prefetch`(질문별 자동 조회 조건 최대 12건)를 받고 NDJSON으로 조회 요청·본문 조각·세션·검증된 최종 답변 또는 오류를 보냅니다. |
| `POST /chat/query` | 호스트가 발급한 일회성 `id`와 브라우저에서 조회한 `data`를 전송합니다. |
| `POST /chat/forget` | `session`에 연결된 대화 상태를 삭제합니다. |

채팅 POST에는 `Content-Type: application/json`과 `X-StockDeck-AI: 1`이 필요합니다. 로컬 호스트와 브라우저의 동일 출처를 검사하고 본문을 64 KiB로 제한합니다. 대화 중 브라우저의 자료 조회 회신을 기다리므로 스트림은 압축하지 않습니다. 호스트가 없으면 HTTP 503을 반환합니다. [연결 방법과 데이터 범위](ai.md) 및 [요청·응답 형식](../src/chat/protocol.ts)을 참고하세요.

[분석 요청](../backend/src/analysis/mod.rs)의 `selection`은 `code`, `interval`(1분·5분·15분·1시간·일·주·월), `adjusted`(수정주가), `unified`(통합 원주가), `bounds`(화면에 적용한 `oldest`와 `latest`), `range`(집계 후 0부터 세는 시작·끝 인덱스, 양쪽 포함)로 구성됩니다. 서버는 같은 범위의 기초 1분봉 또는 일봉을 PostgreSQL에서 읽어 집계합니다. 화면에서 보낸 봉 개수 `expected`와 시각·OHLCV의 변경 감지용 `checksum`을 대조합니다. 값이 달라졌으면 HTTP 409를 반환합니다. 차트 시세를 새로고침한 뒤 구간을 다시 선택하세요.

- 백테스트에는 `buy`와 `sell`에 [수식 파서](../src/chart/studies/formula.ts)의 반환값을 전달합니다. Rust에서 허용된 연산·기간과 노드 수를 다시 검사합니다. `costPercent`는 0 이상 100 미만의 편도 비용률입니다.
- 유사 패턴은 `all`로 전체 종목 여부, `volumeWeight`로 0~1 범위의 거래량 비중, `horizon`으로 이후 관찰할 1~60개 봉을 설정합니다. 검색 구간은 5봉 이상이어야 합니다. 전 종목 검색은 KRX 원주가의 일·주·월봉에서 사용할 수 있습니다. 다른 요청을 막지 않도록 검색은 별도의 작업 스레드에서 한 번에 한 건씩 처리합니다.

요청과 응답의 전체 예시는 [브라우저 통합 테스트](../tests/connected.browser.mjs)에서 확인할 수 있습니다.

## 장애 확인

```sh
curl -s http://127.0.0.1:4173/api/v1/status
curl -s http://127.0.0.1:4173/api/v1/chat/status
tail -n 30 data/logs/stockdeck.*.log
```

- 시세가 비면 `sync.error`와 공공데이터포털의 금융위원회_주식시세정보 활용 승인을 확인하세요. 인증 실패와 요청 한도 초과는 즉시 중단합니다. 일시적인 통신 실패와 외부 HTTP 5xx 응답은 요청당 최대 3회 시도합니다.
- 토스증권 시세가 비면 **데이터 관리**에서 두 인증 정보의 설정 여부를 확인하세요. 설정 여부는 실제 인증 성공을 보장하지 않습니다. 401이 반복되면 같은 클라이언트로 다른 프로세스가 토큰을 발급하는지도 확인하세요.
- 기업 자료가 비면 OpenDART 키와 해당 종목의 고유번호·사업보고서 제공 여부를 확인하세요. 우선주 등은 보통주와 종목코드가 달라 고유번호를 연결할 수 없는 경우가 있습니다.
- 로그는 UTC 날짜별로 최대 7개를 보관합니다. 메서드, 매칭된 경로, HTTP 상태 코드, 처리 시간, 수집 진행 상황 및 분류된 오류를 기록합니다. 요청 본문·인증 헤더·쿼리 문자열과 외부 응답 본문은 기록하지 않습니다.
- PostgreSQL 백업과 별도로 브라우저에서 작업공간과 대화를 관리합니다.
