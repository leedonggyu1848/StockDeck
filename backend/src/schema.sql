PRAGMA journal_mode = WAL;

-- 한 거래일의 두 시장을 모두 검증한 뒤 하나의 트랜잭션으로 공개한다.
CREATE TABLE IF NOT EXISTS sessions (
    day INTEGER PRIMARY KEY,
    count INTEGER NOT NULL,
    checked INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS prices (
    code TEXT NOT NULL,
    day INTEGER NOT NULL,
    market TEXT NOT NULL,
    name TEXT NOT NULL,
    open INTEGER NOT NULL,
    high INTEGER NOT NULL,
    low INTEGER NOT NULL,
    close INTEGER NOT NULL,
    delta INTEGER NOT NULL,
    volume INTEGER NOT NULL,
    amount INTEGER NOT NULL,
    cap INTEGER NOT NULL,
    shares INTEGER NOT NULL,
    PRIMARY KEY (code, day)
) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS prices_by_day ON prices(day);
CREATE TABLE IF NOT EXISTS cache (
    name TEXT PRIMARY KEY,
    updated INTEGER NOT NULL,
    value TEXT NOT NULL
);

-- 종목별 등락률의 일평균을 한 번만 계산한다.
CREATE TABLE IF NOT EXISTS market_returns (
    day INTEGER NOT NULL,
    market TEXT NOT NULL,
    mean_return REAL NOT NULL,
    PRIMARY KEY (day, market)
) WITHOUT ROWID;

-- 토스증권 통합시세와 KRX 원주가를 섞지 않는다. 하루 단위로 휴장도 캐시하며
-- 수정주가와 원주가는 독립적으로 교체한다. 지수의 소수점도 그대로 보존한다.
CREATE TABLE IF NOT EXISTS toss_sessions (
    symbol TEXT NOT NULL,
    minute INTEGER NOT NULL,
    adjusted INTEGER NOT NULL,
    day INTEGER NOT NULL,
    updated INTEGER NOT NULL,
    bars TEXT NOT NULL,
    PRIMARY KEY (symbol, minute, adjusted, day)
) WITHOUT ROWID;

-- 당일 종목 목록의 수치다. 소속부는 업종과 다르며 최신 거래일만 보관한다.
CREATE TABLE IF NOT EXISTS krx_listing_info (
    code TEXT PRIMARY KEY,
    day INTEGER NOT NULL,
    division TEXT,
    rate REAL
) WITHOUT ROWID;
