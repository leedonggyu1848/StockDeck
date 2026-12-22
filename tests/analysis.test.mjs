import test from 'node:test'
import assert from 'node:assert/strict'
import {
  statistics,
  csvBlob,
  priceCsv,
  rangeDetails,
  tradingSpan,
} from '../src/chart/analysis/stats.ts'
import { aggregate } from '../src/market/series.ts'
import { backtest } from '../src/chart/analysis/backtest.ts'
import { defaultEvents, isEvents } from '../src/chart/events/model.ts'
import { eventsFor, eventGroups } from '../src/chart/events/events.ts'
import { geometry } from '../src/chart/geometry.ts'
import { samsung } from '../src/market/catalog.ts'
import { getBars } from '../src/market/mock.ts'

const data = [110, 120, 90, 130].map((close, i) => ({
  time: Date.UTC(2025, 10, i + 1),
  open: 100 + i * 5,
  low: 80,
  high: 140,
  close,
  volume: i + 1,
}))
test('구간 통계는 시가를 기준으로 이전 고점 낙폭과 저점 상승률을 비교한다', () => {
  const v = statistics(data)
  assert.equal(v.up, 3)
  assert.equal(v.down, 1)
  assert.equal(v.volume, 2.5)
  assert.ok(Math.abs(v.profit - 30) < 1e-6)
  assert.ok(Math.abs(v.rally - 400 / 9) < 1e-6)
  assert.equal(v.mdd, -25)
  assert.ok(priceCsv(data).startsWith('\uFEFF봉 시작(KST),'))
  assert.equal(priceCsv(data).split('\r\n').length, 5)
  assert.equal(statistics([]), null)
})

test('구간 고저점은 원본의 첫 발생일로 찾고 거래대금은 자료가 온전할 때만 합산한다', () => {
  const days = data.map((v, i) => ({
    ...v,
    time: Date.UTC(2026, 10, 23 + i),
    amount: i * 1200,
    high: i === 1 || i === 3 ? 150 : v.high,
    low: i === 2 ? 70 : v.low,
  }))
  for (const unit of ['일', '주', '월']) {
    const selected = aggregate(days, unit)
    const result = rangeDetails(selected, days)
    assert.equal(result.high.time, days[1].time)
    assert.equal(result.low.time, days[2].time)
    assert.equal(result.volume, 10)
    assert.equal(result.amount, 7200)
    assert.equal(rangeDetails(selected, []).high.time, undefined)
    assert.equal(rangeDetails(selected, days.slice(0, 1)).low.time, undefined)
    const missing = aggregate([days[0], { ...days[1], amount: undefined }, days[2]], unit)
    assert.equal(rangeDetails(missing, days).amount, null)
  }
  assert.equal(rangeDetails(days.slice(0, 1), days).amount, 0)
  assert.equal(rangeDetails([], days), null)
})

test('확장 CSV는 시세 기준·마지막 시각과 KRX 집계값을 구분하고 결측 열은 비워 둔다', async () => {
  const extra = { interval: '월', source: '토스 통합', adjusted: true }
  const bars = aggregate(
    data.map((b, i) => ({ ...b, cap: 300 + i, shares: 22 })),
    '월',
  )
  const text = priceCsv(bars, extra)
  assert.deepEqual(text.split('\r\n')[1].split(',').slice(6), [
    '월봉',
    '토스 통합',
    'Y',
    '2025.11.04',
    '',
    '303',
    '22',
  ])
  assert.equal(priceCsv(bars).split('\r\n')[0].split(',').length, 6)
  assert.deepEqual(Buffer.from(await (await csvBlob(bars, extra)).arrayBuffer()), Buffer.from(text))
})

test('16만 봉 전체 구간에서도 가격·거래량 범위와 비교 종목의 낙폭을 계산한다', async () => {
  const { compareMetrics } = await import('../src/chart/analysis/compare.ts')
  const { profile } = await import('../src/chart/studies/technical.ts')
  const { studyBounds } = await import('../src/chart/studies/paintStudies.ts')
  const bars = Array(160_000).fill(data[0])
  bars[0] = { ...data[0], low: 60, volume: 20 }
  bars[bars.length - 1] = { ...data[0], high: 200, volume: 10 }
  const stats = statistics(bars)
  assert.deepEqual([stats.count, stats.low, stats.high], [bars.length, 60, 200])
  assert.equal(profile(bars, 10).step, 14)
  const volume = { key: 'vol', def: {}, lines: [bars.map((bar) => bar.volume)] }
  assert.deepEqual(studyBounds(volume, 0, bars.length), [0, 20])
  assert.deepEqual(studyBounds(volume, 1, bars.length - 1), [0, 10])
  const closes = bars.map((bar) => bar.close)
  closes[0] = 330
  closes[1] = 220
  assert.equal(compareMetrics(bars, closes, 1, bars.length - 1).drawdown, -50)
})

test('구간의 거래일은 실제 일봉을 세고 마지막 주·월봉의 끝과 분봉의 시각을 보존한다', () => {
  const daily = getBars(samsung)
  const weekly = getBars(samsung, '주')
  const monthly = getBars(samsung, '월')
  const minutes = getBars(samsung, '5분')
  assert.equal(monthly.at(-1).endTime, daily.at(-1).time)
  assert.equal(weekly.at(-2).endTime, Date.UTC(2026, 10, 27))
  assert.deepEqual(tradingSpan(weekly.at(-2), weekly.at(-2), '주', daily), {
    days: 5,
    through: Date.UTC(2026, 10, 27),
  })
  assert.deepEqual(tradingSpan(weekly.at(-2), weekly.at(-1), '주', daily), {
    days: 6,
    through: daily.at(-1).time,
  })
  assert.deepEqual(tradingSpan(monthly[0], monthly.at(-1), '월', daily), {
    days: daily.length,
    through: daily.at(-1).time,
  })
  assert.deepEqual(tradingSpan(minutes.at(-79), minutes.at(-2), '5분', daily), {
    days: 2,
    through: minutes.at(-2).time + 4 * 60_000,
  })
})
test('이전 봉 신호를 구간 첫 시가에 적용하고 이후 봉을 참조하지 않는다', () => {
  const rules = { buy: 'C > 100', sell: 'C < 100' }
  const a = backtest(data, [1, 3], rules)
  assert.deepEqual(
    a.fills.map((r) => r.price),
    [105, 115],
  )
  assert.deepEqual(backtest(data, [1, 2], rules), backtest(data.slice(0, 3), [1, 2], rules))
  assert.equal(backtest(data, [3, 1], rules), null)
  assert.ok(backtest(data, [1, 3], rules, 1).active.profit < a.active.profit)
  assert.equal(backtest(data, [0, 3], { buy: '1', sell: '1' }).fills.length, 0)
})
test('주봉에 포함된 이벤트와 노트 위치, 다른 봉 주기의 체결 숨김', () => {
  const bars = getBars(samsung, '주')
  const time = getBars(samsung).at(-4).time
  const events = {
    ...defaultEvents,
    memos: [{ time, end: time, code: samsung.code, interval: '일', id: 'abc', text: 'note' }],
    trades: {
      code: samsung.code,
      interval: '일',
      adjusted: true,
      fills: [{ time, price: 1000, side: 'buy' }],
    },
  }
  assert.ok(isEvents(events))
  const rows = eventsFor(samsung, bars, '주', true, events)
  assert.ok(rows.find((row) => row.kind === '노트' && row.index === bars.length - 2))
  assert.ok(rows.some((row) => row.kind === '실적'))
  assert.ok(!rows.some((row) => row.kind === '매수'))
  const g = geometry(
    { width: 560, height: 450 },
    bars,
    [],
    { count: 120, offset: 0 },
    { events: rows },
  )
  assert.equal(eventGroups(g, g.events).flatMap((v) => v.items).length, g.events.length)
})

test('유사 패턴은 선택 시작 전 확정된 사례만 점수순으로 수집하고 동일 종목 기간이 겹치지 않는다', async () => {
  const { searchPatterns, pearson } = await import('../src/chart/analysis/patterns.ts')
  assert.ok(Math.abs(pearson([1, 2, 3], [6, 5, 4]) + 1) < 1e-8)
  assert.equal(pearson([1, 1, 1], [4, 5, 6]), 0)
  const query = {
    code: samsung.code,
    interval: '일',
    adjusted: true,
    range: [2300, 2349],
    horizon: 10,
    volumeWeight: 0.25,
    all: true,
  }
  const rows = searchPatterns(query)
  assert.equal(rows.length, 30)
  assert.ok(new Set(rows.map((r) => r.code)).size > 1)
  rows.forEach((row, i) => {
    assert.ok(row.score > 0 && row.score <= 100)
    assert.ok(row.to + query.horizon < query.range[0])
    assert.ok(!i || row.score <= rows[i - 1].score)
    for (const other of rows.slice(0, i)) {
      if (other.code === row.code) assert.ok(other.from > row.to || row.from > other.to)
    }
  })
  assert.ok(searchPatterns({ ...query, all: false }).every((r) => r.code === samsung.code))
  assert.deepEqual(searchPatterns({ ...query, range: [0, 20] }), [])
})

test('상관계수는 거래 공백을 건너뛰지 않고 부족한 표본과 상수, 실제 0을 구분한다', async () => {
  const { compareMetrics, rollingComparison } = await import('../src/chart/analysis/compare.ts')
  const main = [4, 2, 2, 3, 6].map((close) => ({ close }))
  const result = (prices) => compareMetrics(main, prices, 0, prices.length - 1)
  const zero = result([4, 4, 6, 6])
  assert.equal(zero.pairs, 3)
  assert.ok(zero.correlation !== null && Math.abs(zero.correlation) < 1e-12)
  for (const [prices, pairs] of [
    [[4, null, null, 7], 0],
    [[4, 5, null, 7], 1],
    [[4, 4, 4, 4], 3],
    [[4, 8, 16, 32], 3],
  ]) {
    assert.equal(result(prices).pairs, pairs)
    assert.equal(result(prices).correlation, null)
  }
  const afterGap = result([4, 8, null, 6, 3])
  assert.equal(afterGap.pairs, 2)
  assert.equal(afterGap.correlation, -1)
  assert.equal(afterGap.drawdown, -62.5)
  assert.equal(rollingComparison([4, 4, 4, 4], [4, 4, 6, 6], 3, 'correlation').at(-1), null)
})

test('모의 지수와 주식의 비교 기준 종가는 일치하고 자기 상관과 상대강도는 각각 1과 100이다', async () => {
  const { benchmark, comparisons, compareMetrics, rollingComparison } =
    await import('../src/chart/analysis/compare.ts')
  const bars = getBars(samsung)
  const source = { stock: samsung, interval: '일', adjusted: true, ha: false }
  const values = [samsung.code, 'KOSPI', 'KOSDAQ', 'sector'].map((code) => benchmark(code, source))
  for (const line of comparisons(values, bars[100].close, 100)) {
    assert.equal(line.prices.length, bars.length)
    assert.ok(Math.abs(line.prices[100] - bars[100].close) < 0.000001)
  }
  const prices = values[0].closes
  const result = compareMetrics(bars, prices, 100, 165)
  assert.equal(result.strength, 100)
  assert.equal(result.excess, 0)
  assert.ok(Math.abs(result.correlation - 1) < 1e-9)
  const rolling = rollingComparison(prices, prices, 20, 'strength')
  assert.equal(rolling[19], null)
  assert.ok(Math.abs(rolling[20] - 100) < 1e-6)
})

test('조건 강조는 조건식이 참인 봉만 남기고 숨긴 규칙과 잘못된 수식을 제외한다', async () => {
  const { highlights, isRule, samples } = await import('../src/chart/analysis/rules.ts')
  const valid = { ...samples[0], expression: 'C > 115' }
  assert.ok(isRule(valid))
  assert.ok(samples.every(isRule))
  assert.equal(isRule({ ...valid, expression: 'fetch()' }), false)
  const matches = highlights(data, [valid, { ...valid, enabled: false }])
  assert.deepEqual([...matches.keys()], [1, 3])
  assert.equal(matches.get(1).length, 1)
})

test('직접 입력한 구간의 한국 시간 분봉 경계와 비거래일을 구분한다', async () => {
  const { periodForDates } = await import('../src/chart/analysis/stats.ts')
  const minute = getBars(samsung, '5분')
  assert.deepEqual(periodForDates(minute, '5분', '2026-11-30T09:00', '2026-11-30T09:10'), [
    minute.length - 78,
    minute.length - 76,
  ])
  assert.equal(periodForDates(minute, '5분', '2026-11-29T09:00', '2026-11-29T09:10'), null)
  assert.equal(periodForDates(data, '일', '2025-11-02', '2025-11-01'), null)
  assert.deepEqual(periodForDates(data, '일', '2025-11-02', '2025-11-03'), [1, 2])
})
