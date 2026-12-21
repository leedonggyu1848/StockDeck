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
