import { capGroup, sizeSummary } from '../src/market/size.ts'
import { dayListings, searchStocks, listings, findListing } from '../src/market/catalog.ts'
import { coverage, recentSessions, tradingDates } from '../src/market/sessions.ts'
import {
  activityMetrics,
  compareActivity,
  marketPosition,
  peerReturns,
  watchComparison,
} from '../src/market/activity.ts'
import { marketSeries, multiple, pointDifference, priceChange } from '../src/market/context.ts'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { bandIndex, breadth, median } from '../src/market/breadth.ts'

test('등락률 구간은 양쪽 경계와 보합, 미제공을 구분한다', () => {
  assert.deepEqual(
    [-5, -4.99, -2, -1.99, -0, 1.99, 2, 4.99, 5, Number.NaN].map(bandIndex),
    [0, 1, 1, 2, 3, 4, 5, 5, 6, -1],
  )
  assert.equal(median([8, 1, 2, 4, Number.NaN]), 3)
  assert.equal(median([8, 1, 2]), 2)
  assert.ok(Number.isNaN(median([])))
})

test('시장 분포는 거래 종목의 등락률을, 거래대금은 등락률 누락 종목까지 집계한다', () => {
  const stocks = [-5, -2, -0.5, 0, 1, 2, 6, null, 0, 9, 12].map((rate, i) => ({
    market: i === 9 ? 'KOSDAQ' : 'KOSPI',
    archived: i === 10,
    quote: { volume: i === 8 ? 0 : 1, rate, amount: i + 1 },
  }))
  const result = breadth(stocks, 'KOSPI')
  assert.deepEqual(result.bins, [1, 1, 1, 1, 1, 1, 1])
  assert.deepEqual(
    [result.up, result.flat, result.down, result.idle, result.missing],
    [3, 1, 3, 1, 1],
  )
  assert.equal(result.median, 0)
  assert.equal(result.advance, 300 / 7)
  assert.equal(result.amount, 36)
  assert.equal(result.concentration, 3000 / 36)
  assert.equal(breadth(stocks, '전체').count, 8)
  assert.ok(Number.isNaN(breadth([], '전체').advance))
  assert.ok(Number.isNaN(breadth([{ price: 2, previous: 1 }], '전체').amount))
})

test('시장 전체는 두 시장 상승 비율을 종목 수로 가중하고 없는 거래일은 빈칸으로 남긴다', () => {
  const data = {
    days: [3, 2, 1],
    breadth: [
      { time: 3, market: 'KOSPI', up: 1, down: 1, flat: 0, amount: 100 },
      { time: 3, market: 'KOSDAQ', up: 0, down: 1, flat: 2, amount: 300 },
      { time: 1, market: 'KOSDAQ', up: 1, down: 0, flat: 0, amount: 10 },
    ],
  }
  const all = marketSeries(data, '전체')
  assert.deepEqual(
    all.map((v) => v?.advance),
    [100, undefined, 20],
  )
  assert.equal(all[2].amount, 400)
  assert.deepEqual(
    marketSeries(data, 'KOSPI').map((v) => v?.advance),
    [undefined, undefined, 50],
  )
  assert.equal(priceChange(105, 100), 5)
  assert.equal(multiple(0, 12), 0)
  assert.ok(Number.isNaN(multiple(1, 0)))
  assert.ok(Number.isNaN(priceChange(100, null)))
})

test('종목 비교는 같은 날의 실제 거래만 포함하고 비교 불가 값은 정렬 끝에 둔다', () => {
  const stocks = [110, 100, 80, 120, 115, 99].map((price, i) => ({
    code: String(i),
    market: 'KOSPI',
    price,
    quote: {
      time: i === 4 ? 2 : 3,
      volume: i === 3 ? 0 : 100,
      amount: 200,
      rate: i === 5 ? null : i === 2 ? -3 : 1,
    },
  }))
  const base = {
    close5: 100,
    close20: 100,
    close60: null,
    meanVolume: 50,
    meanAmount: 0,
    high20: 100,
    low20: 80,
  }
  const data = {
    days: [3],
    activity: {
      0: { ...base, changes: { 5: 10, 20: 10 } },
      1: { ...base, meanVolume: 60, changes: { 5: 0, 20: 0 } },
      2: { ...base, changes: { 5: -20, 20: -20 } },
    },
  }
  const ids = (filter, asc = false) =>
    compareActivity(stocks, data, '전체', '5일 등락률', asc, filter).map((s) => s.code)
  assert.deepEqual(ids('모든 종목'), ['0', '1', '2', '5'])
  assert.deepEqual(ids('모든 종목', true), ['2', '1', '0', '5'])
  assert.deepEqual(ids('거래량 2배 이상'), ['0', '2'])
  assert.deepEqual(ids('거래대금 2배 이상'), [])
  assert.deepEqual(ids('20일 고가 돌파'), ['0'])
  assert.deepEqual(ids('20일 저가 이탈'), [])
  assert.deepEqual(marketPosition(stocks[0], stocks), { rank: 1, count: 3, ties: 2 })
  assert.deepEqual(marketPosition(stocks[2], stocks), { rank: 3, count: 3, ties: 1 })
  assert.equal(marketPosition(stocks[5], stocks), null)
})

test('비교 기간마다 실제 양 끝 가격이 있는 같은 시장 종목으로 중앙값을 계산한다', () => {
  const list = [110, 120, 90, 900, 990].map((price, i) => ({
    code: String(i),
    price,
    market: i === 3 ? 'KOSDAQ' : 'KOSPI',
    quote: { time: 100, volume: i === 4 ? 0 : 200, rate: i === 2 ? null : i + 1 },
  }))
  const data = {
    days: [100],
    activity: {
      0: { changes: { 5: 10, 20: 10 } },
      1: { changes: { 5: 20 } },
      2: { changes: { 5: -10 } },
      3: { changes: { 5: 800 } },
      4: { changes: { 5: 890 } },
    },
  }
  const rows = peerReturns(list[0], list, data)
  assert.deepEqual(
    rows.map((r) => r.count),
    [2, 3, 1, 0],
  )
  assert.equal(rows[0].gap, -0.5)
  assert.equal(rows[1].median, 10)
  assert.ok(Number.isNaN(rows[3].gap))
  assert.deepEqual(peerReturns(list[4], list, data), [])
})

test('수집 현황은 주말·오늘을 건너뛰며 미조회와 정상 0건을 구분한다', () => {
  const today = Date.UTC(2026, 0, 5)
  const rows = [
    { time: Date.UTC(2026, 0, 2), count: 100 },
    { time: Date.UTC(2026, 0, 1), count: 0 },
    { time: Date.UTC(2025, 11, 31), count: 50 },
  ]
  assert.deepEqual(
    recentSessions(rows, today).map((r) => r.session?.count),
    [undefined, undefined, 50, 0, 100],
  )
  assert.deepEqual(coverage(rows), [
    ['2026', { active: 1, empty: 1, rows: 100 }],
    ['2025', { active: 1, empty: 0, rows: 50 }],
  ])
})

test('과거 종목 목록은 그날 명칭과 시장으로 검색하며 최신 종목 상태를 바꾸지 않는다', () => {
  const before = listings
  const stock = findListing('005930')
  const old = dayListings([
    { code: '005930', name: '옛이름', market: 'KOSDAQ', price: 5000 },
    { code: '00001K', name: '옛기업', market: 'KOSPI', price: 13000 },
  ])
  assert.deepEqual(searchStocks('ㅇㅇㄹ', old), [old[0]])
  assert.deepEqual(searchStocks('코드없음', old), [])
  assert.deepEqual(searchStocks('KOSPI', old), [old[1]])
  assert.equal(searchStocks('옛기업').length, 0)
  assert.equal(listings, before)
  assert.equal(findListing('005930'), stock)
  assert.equal(findListing('00001K'), undefined)
  assert.deepEqual(
    tradingDates(
      [10, 8, 7, 6, 1].map((time) => ({ time, count: time === 7 ? 0 : 2 })),
      { oldest: 6, latest: 8 },
    ),
    [6, 8],
  )
})

test('기준가가 달라진 종목은 누적 등락률로 순위를 매기고 결측 시 단순 원주가로 대체하지 않는다', () => {
  const stock = { code: 'A', market: 'KOSDAQ', price: 1100, quote: { volume: 130, time: 65 } }
  const other = { ...stock, code: 'B', price: 122 }
  const row = {
    changes: { 5: 10, 20: null },
    close5: 100,
    close20: 100,
    rebase: { time: 63, previous: 100, base: 1000 },
  }
  const context = { days: [65], activity: { A: row, B: { changes: { 5: 22 } } } }
  const metrics = activityMetrics(stock, row)
  assert.equal(metrics['5일 등락률'], 10)
  assert.ok(Number.isNaN(metrics['20일 등락률']))
  assert.deepEqual(
    compareActivity([stock, other], context, '전체', '5일 등락률', false, '모든 종목'),
    [other, stock],
  )
  assert.deepEqual(
    compareActivity([stock, other], context, '전체', '5일 등락률', false, '기준가 변경 이력'),
    [stock],
  )
  assert.equal(peerReturns(stock, [stock, other], context)[1].gap, -6)
})

test('시총 구간은 정확한 경계에서 한 번씩만 분류하고 거래한 종목의 대금과 중앙값을 비교한다', () => {
  const list = [100000, 99999.99, 10000, 9999, 1000, 999.99, 0, undefined, 42].map(
    (capitalization, i) => ({
      capitalization,
      market: 'KOSPI',
      quote: { volume: i === 8 ? 0 : 1, rate: i === 7 ? null : i - 1, amount: 100 },
    }),
  )
  const groups = sizeSummary(list)
  assert.deepEqual(
    groups.map((g) => g.count),
    [1, 2, 2, 1, 2],
  )
  assert.deepEqual(
    groups.map((g) => g.amountShare),
    [12.5, 25, 25, 12.5, 25],
  )
  assert.equal(groups[1].summary.median, 0.5)
  assert.equal(groups[4].summary.missing, 1)
  assert.equal(capGroup(99999.999), '1조 ~ 10조')
  assert.equal(capGroup(0), '시총 미제공')
  assert.equal(sizeSummary([]).length, 4)
  assert.ok(Number.isNaN(sizeSummary([])[0].amountShare))
})

test('시장 흐름은 선택일 전날 상승 비율과 직전 20일 평균만 사용하며 결측을 건너뛰지 않는다', () => {
  const days = Array.from({ length: 80 }, (_, i) => 80 - i)
  const breadth = days.map((time) => ({
    market: 'KOSPI',
    time,
    up: time === 21 ? 3 : 1,
    down: 1,
    flat: 0,
    amount: time > 21 ? 999999 : time * 100,
  }))
  const series = marketSeries({ days, breadth }, '전체')
  const first = series.slice(-60)[0]
  assert.equal(first.time, 21)
  assert.equal(first.previous, 50)
  assert.equal(first.difference, 25)
  assert.equal(pointDifference(first.difference), '+25.0%p')
  assert.equal(pointDifference(-0.001), '0.0%p')
  assert.equal(pointDifference(Number.NaN), '—')
  assert.equal(first.mean, 1050)
  assert.equal(first.amountRatio, 2)
  assert.equal(series[19].mean, null)
  const gap = marketSeries({ days, breadth: breadth.filter((b) => b.time !== 20) }, 'KOSPI')
  assert.equal(gap[19], null)
  assert.equal(gap[20].previous, null)
  assert.ok(Number.isNaN(gap[20].difference))
  assert.ok(Number.isNaN(gap[39].amountRatio))
  assert.ok(Number.isFinite(gap[40].amountRatio))
})

test('관심 목록은 필터 결과와 시장 전체의 중앙값을 구분하고 기간에 맞는 표본만 센다', () => {
  const source = [1, -2, 3, 0, 4, 10].map((rate, i) => ({
    code: String(i),
    quote: { volume: i === 4 ? 0 : 100, rate, time: i === 5 ? 1 : 2 },
    archived: false,
  }))
  const history = {
    days: [2],
    activity: {
      0: { changes: { 20: 10 } },
      1: { changes: { 20: null } },
      2: { changes: { 20: 5 } },
      3: { changes: { 20: 0 } },
      4: { changes: { 20: 90 } },
      5: { changes: { 20: 6 } },
    },
  }
  const selected = source.slice(0, 2)
  assert.deepEqual(watchComparison(selected, source, history, '20일 등락률'), {
    period: '20일 등락률',
    up: 1,
    flat: 0,
    down: 0,
    count: 1,
    total: 3,
    median: 10,
    baseline: 5,
    gap: 5,
  })
  const day = watchComparison(selected, source, history, '거래대금 배수')
  assert.deepEqual(day, {
    period: '당일 등락률',
    up: 1,
    flat: 0,
    down: 1,
    count: 2,
    total: 4,
    median: -0.5,
    baseline: 0.5,
    gap: -1,
  })
  assert.ok(Number.isNaN(watchComparison(selected, source, history, '60일 등락률').gap))
})
