-- 일자별 수집 기록과 원본·패턴용 일봉의 건수를 같은 스냅샷으로 읽는다.
WITH daily AS (
    SELECT day,
        count(*) AS actual,
        count(*) FILTER (WHERE volume = 0) AS idle,
        count(*) FILTER (WHERE volume > 0 AND low > 0 AND high > 0 AND open > 0 AND close > 0) AS bars,
        bool_or(market = 'KOSPI') AND bool_or(market = 'KOSDAQ') AS both,
        array_agg(code) FILTER (WHERE missing_range) AS excluded,
        count(*) FILTER (WHERE
            market NOT IN ('KOSPI', 'KOSDAQ') OR volume < 0 OR amount < 0 OR cap < 0 OR shares < 0
            OR least(open, high, low, close) < 0
            OR (volume > 0 AND NOT missing_range AND (
                low <= 0 OR open NOT BETWEEN low AND high OR close NOT BETWEEN low AND high
            ))
        ) AS invalid
    FROM (
        SELECT *, volume > 0 AND close > 0 AND open = 0 AND high = 0 AND low = 0 AS missing_range
        FROM prices
    ) AS raw
    GROUP BY day
)
SELECT day, s.count, coalesce(d.actual,0), coalesce(d.idle,0), coalesce(d.bars,0),
       coalesce(cardinality(p.codes),0)::bigint, coalesce(d.both,true),
       coalesce(d.excluded,'{}'), coalesce(d.invalid,0)
FROM sessions s FULL JOIN daily d USING(day)
FULL JOIN pattern_days p USING(day)
ORDER BY day;
