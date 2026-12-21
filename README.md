# <img src="public/stockdeck.svg" width="32" alt=""> StockDeck

코스피·코스닥 시세와 공시를 한 화면에서 보고 매매 조건을 시험하는 개인용 로컬 앱입니다. React로 작업창과 차트를 그리며 Rust 서버가 KRX·OpenDART·토스증권 데이터를 수집하고 PostgreSQL에 저장합니다. 구간 백테스트와 유사 패턴 검색도 로컬에서 실행합니다.

[차트 사용법](docs/chart.md) · [서버와 API](docs/backend.md) · [프론트엔드 설계](docs/frontend.md) · [라이트 모드 예시](docs/screens/light.png)

## 실행하기

Docker와 Docker Compose v2.20.2 이상을 준비하세요. Compose가 React 화면과 Rust 서버를 하나의 앱 이미지로 빌드하고 PostgreSQL 17을 별도 컨테이너로 실행합니다.

1. 프로젝트 루트에 `.env`가 있으면 그대로 사용합니다. 처음 설정하는 경우에만 [환경 변수 예시](.env.example)를 복사하고 아래 서비스의 인증 정보를 채웁니다.
2. [KRX OPEN API](https://openapi.krx.co.kr/contents/OPP/INFO/service/OPPINFO004.cmd)의 `KRX_API_KEY`와 유가증권·코스닥 **일별매매정보** 두 서비스의 이용 승인을 확인합니다. 최초 종목 목록을 만드는 데 필요합니다.
   - [OpenDART](https://opendart.fss.or.kr/)의 `OPENDART_API_KEY`로 기업 개요, 공시와 연간·분기 실적을 조회합니다.
   - [토스증권 Open API](https://openapi.tossinvest.com/)의 `TOSS_CLIENT_ID`와 `TOSS_CLIENT_SECRET`을 함께 설정하면 통합 시세, 분봉, 호가, 수급과 지수 비교가 열립니다. 토큰은 서버가 관리합니다. [같은 클라이언트로 토큰을 다시 발급하면 이전 토큰이 만료](https://openapi.tossinvest.com/openapi-docs/faq.md)되므로 같은 키를 쓰는 서버는 한 번에 하나만 실행하세요.
3. 프로젝트 폴더에서 아래 명령을 실행합니다.

```sh
docker compose up -d
```

[StockDeck 열기](http://127.0.0.1:4173/) · 첫 실행은 이미지 다운로드와 Rust 컴파일에 몇 분 걸릴 수 있습니다. `docker compose ps`에서 `app`과 `db`가 모두 `healthy`이면 준비된 상태입니다.

| 작업 | 명령 |
|---|---|
| 로그 확인 | `docker compose logs -f app` |
| 코드 변경 반영 | `docker compose up -d --build` |
| .env 변경 반영 | `docker compose up -d` |
| 전체 종료 | `docker compose down` |

시세는 `stockdeck-pg17` 볼륨에 유지됩니다. **`down -v`는 DB 볼륨을 삭제할 수 있습니다.** 기존 SQLite 파일이 있으면 처음에 한 번 이관합니다. 기존 단독 PostgreSQL 컨테이너를 사용 중인 환경은 [전환 방법](docs/backend.md#postgresql-시작과-이관)을 먼저 확인하세요.

### 개발용 실행

Node.js 22.18 이상, npm, Rust stable과 Cargo가 필요합니다. Linux에서는 C 컴파일러, `pkg-config`, OpenSSL 개발 패키지도 준비하세요. Ubuntu의 패키지명은 `build-essential`, `pkg-config`, `libssl-dev`입니다. 기본 실행에는 Docker가 필요합니다. 별도 로컬 PostgreSQL을 쓰려면 [서버 설정](docs/backend.md)에 따라 `STOCKDECK_DATABASE_URL`을 지정하세요.

같은 API 키를 쓰는 Compose 앱은 `docker compose stop app`으로 먼저 중지하세요.

```sh
npm ci
npm run dev
```

터미널의 Vite 주소를 엽니다. 기본값은 [127.0.0.1:5173](http://127.0.0.1:5173/)이며 `/api` 요청은 자동 실행한 Rust 개발 서버로 전달됩니다. 프론트엔드 변경은 즉시 반영됩니다. Rust 코드나 환경 변수를 바꾸면 재실행하세요. 앱 창을 열지 않고 릴리스 빌드를 실행하려면 `npm run build && npm run preview`를 사용합니다.

## 처음 열었을 때

- **KRX 시세 수집**은 기본 3,650일의 평일을 최신순으로 확인합니다. 최근 거래일이 저장되면 바로 사용할 수 있습니다. 첫 실행은 수천 회의 KRX 요청으로 수십 분 이상 걸릴 수 있습니다. 수집이 끝나면 하단 **N거래일 반영**을 누르세요. 이후 실행에서는 저장된 거래일을 재사용합니다.
- 하단 **데이터 관리**에서 KRX 저장 기간·거래일 수·DB 용량과 인증 정보 설정 여부를 확인합니다. 토스증권을 연결하면 한국 시간 기준 거래 일정도 표시합니다. **시세 갱신**으로 기본 기간 또는 최근 1·3·5·10년을 선택해 수집합니다. 수집 중지 후 같은 기간을 다시 요청하면 빠진 날부터 이어집니다. 짧은 기간을 선택해도 기존 데이터는 유지됩니다.
- **N거래일 반영**을 누르면 새로 저장된 시세로 화면을 다시 엽니다. 수집 중에 분석 구간이 임의로 이동하지 않도록 화면을 연 시점의 범위를 유지합니다. 당일 자료가 비어 있으면 마지막으로 받은 거래일을 표시합니다.
- **차트**와 **회사정보**에서 종목명·초성·코드로 각각 검색합니다. 일부 종목은 영문 별칭으로도 찾을 수 있습니다. **+**로 새 탭을 열고 창 가장자리로 끌어 분할합니다. 같은 색으로 연결한 창끼리 종목과 날짜 등을 동기화할 수 있습니다.
- **차트 유형**에서 KRX 원주가, 토스 통합 원주가 또는 토스 통합 수정주가를 고릅니다. 분봉은 **기간**에서 범위를 바꿉니다. **종목 비교**로 종목, 지수와 국내 섹터를 겹쳐 봅니다.
- **회사정보**에서 **호가**로 매수·매도 잔량과 가격 제한을, **수급**으로 종목·시장별 매매를 확인합니다. **재무**에서 연간·분기·최근 4분기를 전환하고, **공시**에서 연도·공시명·제출인으로 찾습니다.
- **보조지표**에서 지표와 수식을 조합합니다. 왼쪽 도구로 추세선과 [Anchored VWAP](docs/chart.md#anchored-vwap)을 연속해서 그립니다. Esc를 누르면 이동 모드로 돌아갑니다. **전체**로 저장된 이력 끝까지 축소할 수 있습니다.
- **백테스트**에서 매수·매도 수식과 편도 비용을 정합니다. 직전 봉까지 계산한 신호를 다음 봉 시가에 체결하고 단순 보유와 수익률·최대 낙폭을 비교합니다. **구간 분석**에서는 통계, 유사 패턴, 공시 원문, 노트와 CSV도 사용할 수 있습니다.
- **AI 채팅**은 입력한 내용에 관계없이 `hello world`를 표시합니다. 질문 원문은 이 브라우저에 남습니다. 채팅에서 분석을 실행하는 기능은 아직 없습니다.

## 데이터 범위

| 구분 | 실제 데이터 모드 |
|---|---|
| KRX | 코스피·코스닥 원주가 일봉, 등락률, 거래량·거래대금, 시가총액, 상장주식 수, 코스닥 소속부와 시장별 순위 |
| 토스증권 시세 | 최근 체결과 호가, KRX·NXT 통합 원주가와 수정주가, 1·5·15분봉과 1시간봉, 일·주·월봉, 상장 정보와 거래 일정 |
| 토스증권 수급 | 종목 순매수는 주, 시장 순매수는 억 원 단위입니다. **금액 순위**에서 최근 투자자별 순매수·순매도 상위 종목의 실제 금액을 조회합니다. 기관 상세, 외국인 보유율, 프로그램·공매도 거래, 신용·대차 잔고를 볼 수 있습니다. |
| 비교 | 토스증권 연결 시 KOSPI·KOSDAQ 지수를 사용합니다. 키가 없으면 KRX 자체 동일가중선을 표시합니다. 섹터 비교는 현재 구성 종목의 KRX 등락률을 동일 가중으로 누적합니다. |
| OpenDART | 기업 개요, 최근 1년·연도별 공시 전체 페이지와 원문 링크, 연간·분기 실적, 배당금과 투자 지표 |
| 분석 | 화면에서 선택한 시세와 주기를 사용합니다. 실제 주문 전송은 없습니다. 원주가의 분할·배당락은 수익률에 영향을 줍니다. [계산과 한계](docs/chart.md#6-비교-통계-백테스트와-검색)를 참고하세요. |

하단의 **KRX 일봉 기준일**과 **통합 체결 시각**을 구분하세요. 시장과 갱신 시점에 따라 가격이 다를 수 있습니다. 장중 수급과 진행 중인 일·주·월봉은 바뀔 수 있습니다. 공매도 순보유잔고, 증권사 실적 전망과 뉴스는 실제 모드에서 제공하지 않습니다. 누락된 값은 비워 두거나 오류를 표시합니다.

원하면 주소 끝에 `?demo=1`을 붙여 16개 예시 종목으로 별도 작업공간을 엽니다. 데모를 열어도 이미 실행 중인 서버의 수집은 계속됩니다.

![예시 데이터 모드의 기본 작업공간](docs/screens/dark.png)

## 저장 위치와 로그

- 기본 데이터베이스는 Docker 볼륨 `stockdeck-pg17`의 PostgreSQL입니다. 원본 `data/stockdeck.sqlite3`는 남겨 두며 이후 갱신은 PostgreSQL에만 저장합니다. 호스트에는 `127.0.0.1`로만 포트를 공개합니다. 키는 서버에서 읽으며 `VITE_` 접두사를 붙이지 않습니다. 기본 데이터 폴더와 `.env`는 Git에서 제외합니다.
- 콘솔과 `data/logs/stockdeck.YYYY-MM-DD.log`에 수집 진행, HTTP 경로·상태·처리 시간과 오류 분류를 남깁니다. 일별 파일은 최대 7개 보관합니다. 자세한 로그는 `STOCKDECK_LOG=debug`로 켭니다. [설정과 장애 진단](docs/backend.md)에서 확인할 수 있습니다.
- 작업공간·도형·노트·채팅·초안은 브라우저의 `localStorage`에 저장합니다. 실제 모드는 `stockdeck.krx.*`, 데모는 기존 `orbit.*`을 사용합니다. 포트나 브라우저 프로필이 바뀌면 별도의 작업공간이 열립니다. 탭을 닫기 전에 보관할 작업은 **레이아웃 → 작업공간 저장 · 불러오기**에서 저장하세요.

## 검증

```sh
npm test
npm run test:rust
npm run test:ui
node scripts/benchmark.mjs
cargo fmt --manifest-path backend/Cargo.toml --check
cargo clippy --manifest-path backend/Cargo.toml --locked --all-targets -- -D warnings
```

UI 테스트는 타입 검사와 프로덕션 빌드 후 Chrome에서 실행됩니다. Rust와 브라우저 통합 테스트는 임시 PostgreSQL 컨테이너를 사용합니다. 이관 테스트는 임시 SQLite 파일을 생성합니다. 테스트는 실제 API 키와 시세 DB를 사용하지 않습니다. 다른 Chromium 실행 파일은 `CHROME_PATH=/경로/chromium npm run test:ui`로 지정합니다.

[기존 HTML 시안](docs/prototype/index.html) · [React 소스](src) · [Rust 소스](backend/src) · [테스트](tests)
