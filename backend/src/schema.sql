
-- 한 거래일의 두 시장을 모두 검증한 뒤 하나의 트랜잭션으로 공개한다.
CREATE TABLE IF NOT EXISTS sessions (
    day BIGINT PRIMARY KEY,
    count BIGINT NOT NULL,
    checked BIGINT NOT NULL
);
CREATE TABLE IF NOT EXISTS prices (
    code TEXT NOT NULL,
    day BIGINT NOT NULL,
    market TEXT NOT NULL,
    name TEXT NOT NULL,
    open BIGINT NOT NULL,
    high BIGINT NOT NULL,
    low BIGINT NOT NULL,
    close BIGINT NOT NULL,
    delta BIGINT NOT NULL,
    volume BIGINT NOT NULL,
    amount BIGINT NOT NULL,
    cap BIGINT NOT NULL,
    shares BIGINT NOT NULL,
    PRIMARY KEY (code, day)
);
CREATE INDEX IF NOT EXISTS prices_by_day ON prices(day);
CREATE INDEX IF NOT EXISTS prices_by_day_market_cap ON prices(day, market, cap);
CREATE TABLE IF NOT EXISTS cache (
    name TEXT PRIMARY KEY,
    updated BIGINT NOT NULL,
    value TEXT NOT NULL
);

-- 종목별 등락률의 일평균을 한 번만 계산한다.
CREATE TABLE IF NOT EXISTS market_returns (
    day BIGINT NOT NULL,
    market TEXT NOT NULL,
    mean_return DOUBLE PRECISION NOT NULL,
    PRIMARY KEY (day, market)
);

-- 토스증권 통합시세와 KRX 원주가를 섞지 않는다. 하루 단위로 휴장도 캐시하며
-- 수정주가와 원주가는 독립적으로 교체한다. 지수의 소수점도 그대로 보존한다.
CREATE TABLE IF NOT EXISTS toss_sessions (
    symbol TEXT NOT NULL,
    minute BOOLEAN NOT NULL,
    adjusted BOOLEAN NOT NULL,
    day BIGINT NOT NULL,
    updated BIGINT NOT NULL,
    bars TEXT NOT NULL,
    PRIMARY KEY (symbol, minute, adjusted, day)
);

-- 일봉의 첫 체결 이전에 확인한 빈 날짜는 한 행으로 보관한다.
CREATE TABLE IF NOT EXISTS toss_daily_prefix (
    symbol TEXT NOT NULL,
    adjusted BOOLEAN NOT NULL,
    first_day BIGINT NOT NULL,
    updated BIGINT NOT NULL,
    PRIMARY KEY (symbol, adjusted)
);

-- 당일 종목 목록의 수치다. 소속부는 업종과 다르며 최신 거래일만 보관한다.
CREATE TABLE IF NOT EXISTS krx_listing_info (
    code TEXT PRIMARY KEY,
    day BIGINT NOT NULL,
    division TEXT,
    rate DOUBLE PRECISION
);
CREATE TABLE IF NOT EXISTS migrations (name TEXT PRIMARY KEY);
CREATE TABLE IF NOT EXISTS symbols(code TEXT PRIMARY KEY);

-- Data revisions are committed with their writes, including imports from other app processes.
CREATE TABLE IF NOT EXISTS revisions (kind TEXT PRIMARY KEY, version BIGINT NOT NULL);
INSERT INTO revisions VALUES ('krx',0),('toss',0) ON CONFLICT DO NOTHING;

-- One complete KRX session per row, used only for cross-symbol pattern search.
CREATE TABLE IF NOT EXISTS pattern_days (
    day BIGINT PRIMARY KEY,
    codes TEXT[] NOT NULL,
    closes BIGINT[] NOT NULL,
    volumes BIGINT[] NOT NULL,
    CHECK (cardinality(codes)=cardinality(closes) AND cardinality(codes)=cardinality(volumes))
);
