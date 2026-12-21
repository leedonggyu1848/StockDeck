import assert from 'node:assert/strict'
import { test } from 'node:test'
import { installCatalog, searchStocks, findListing } from '../src/market/catalog.ts'
import { getBars, resource, resources, setPeriod } from '../src/market/data.ts'
import { dayMs } from '../src/market/series.ts'
import { marketBars, alignHistory, annualHistory, actions } from '../src/market/history.ts'
import { eventsFor } from '../src/chart/events/events.ts'
import { defaultEvents } from '../src/chart/events/model.ts'
import { initialWorkspace } from '../src/workspace/state.ts'
import { serialize, deserialize } from '../src/workspace/storage.ts'

test('실제 종목 검색과 일·주봉이 원주가를 공유하고 예시 이벤트는 섞이지 않는다', async (t) => {
  const start = Date.UTC(2025, 0, 6)
  const quote = {
    name: '테스트',
    market: 'KOSDAQ',
    price: 200,
    previous: 100,
    capitalization: 3,
    shares: 500,
    amount: 43,
    volume: 5,
  }
  installCatalog([
    { ...quote, code: '0001A0', name: '테스트우' },
    { ...quote, code: '000123' },
  ])
  const stock = findListing('000123')
  assert.equal(searchStocks('테스트')[0], stock)
  assert.equal(searchStocks('0001a0')[0].name, '테스트우')
  assert.deepEqual(marketBars(stock, '일'), [])
  assert.equal(findListing('005930'), undefined)
  setPeriod({ oldest: start, latest: start + dayMs })
  const bars = [
    {
      time: start,
      open: 100,
      close: 105,
      low: 99,
      high: 110,
      volume: 10,
      amount: 1001,
      cap: 32000,
    },
    {
      time: start + dayMs,
      open: 110,
      close: 200,
      low: 105,
      high: 210,
      volume: 5,
      amount: 43,
      cap: 33000,
    },
  ]
  const network = t.mock.method(globalThis, 'fetch', async () => Response.json(bars))
  const source = resources(stock.code).candles
  source.load()
  source.load()
  await new Promise((resolve) => setImmediate(resolve))
  assert.equal(network.mock.calls.length, 1)
  const daily = getBars(stock)
  assert.equal(marketBars(stock, '일', false), daily)
  assert.deepEqual(actions(stock), [])
  const weekly = getBars(stock, '주')
  assert.deepEqual(weekly[0], {
    time: start,
    endTime: start + dayMs,
    open: 100,
    close: 200,
    low: 99,
    high: 210,
    volume: 15,
    amount: 1044,
    cap: 33000,
  })
  assert.deepEqual(alignHistory([{ time: start + 2 * dayMs }], weekly, '주'), [undefined])
  assert.deepEqual(eventsFor(stock, daily, '일', false, defaultEvents), [])
  const filings = [1, 2].map((i) => ({
    time: start + i * dayMs,
    title: '공시 ' + i,
    receipt: '2025010700000' + i,
    filer: '테스트',
  }))
  network.mock.mockImplementation(async () => Response.json({ data: { filings } }))
  resources(stock.code).profile.load()
  await new Promise((resolve) => setImmediate(resolve))
  const events = eventsFor(stock, weekly, '주', false, defaultEvents)
  assert.deepEqual(
    events.map((e) => e.receipt),
    [filings[0].receipt],
  )
})

test('실적 지표는 접수일 이후에만 표시하고 과거 연도 정정으로 되돌리지 않는다', () => {
  const reports = [
    { year: 2022, time: 1 },
    { year: 2023, time: 5 },
    { year: 2024, time: 3 },
    { year: 2025, time: 6 },
  ]
  const bars = [0, 1, 2, 3, 4, 5, 6].map((time) => ({ time, endTime: time }))
  const rows = alignHistory(annualHistory(reports), bars, '일')
  assert.deepEqual(
    rows.map((row) => row?.year),
    [undefined, 2022, 2022, 2024, 2024, 2024, 2025],
  )
})

test('최신 시세 목록에서 빠진 종목도 차트, 비교와 채팅을 복원한다', () => {
  const past = { code: '000123', name: '이전 종목', market: 'KOSPI', time: 1 }
  const active = { code: '000456', name: '현재 종목', market: 'KOSDAQ', time: 2 }
  installCatalog([past, active])
  const state = initialWorkspace()
  state.panels['tab-chart'].compare = { codes: [past.code], anchor: null }
  state.panels['tab-chart'].display = { ...state.panels['tab-chart'].display, adjusted: false }
  state.panels['tab-chat'].questions = [{ stock: findListing(past.code), text: '테스트' }]
  const saved = serialize(state)
  installCatalog([active], [past])
  assert.deepEqual(searchStocks(past.name), [])
  const restored = deserialize(saved)
  assert.equal(restored.panels['tab-chart'].stock.archived, true)
  assert.equal(restored.panels['tab-company'].stock.quote.time, 1)
  assert.equal(restored.panels['tab-chat'].questions[0].stock.code, past.code)
  assert.deepEqual(JSON.parse(serialize(restored)), JSON.parse(saved))
})

test('요청 실패는 명시적으로 노출하고 재시도할 수 있다', async () => {
  let calls = 0
  const source = resource(async () => {
    if (calls++ === 0) throw Error('실패')
    return [1]
  })
  source.load()
  await new Promise((resolve) => setImmediate(resolve))
  assert.equal(source.read().error, '실패')
  source.load()
  await new Promise((resolve) => setImmediate(resolve))
  assert.deepEqual(source.read().data, [1])
})

test('상장 전과 거래정지 기간은 비교선과 상관계수에서 결측으로 보존한다', async () => {
  const { alignCloses, comparisons, rollingComparison } =
    await import('../src/chart/analysis/compare.ts')
  const bars = [0, 1, 2, 3].map((i) => ({ time: Date.UTC(2025, 0, 6) + dayMs * i, close: 100 + i }))
  const closes = alignCloses(bars, [bars[1], bars[3]], '일')
  assert.deepEqual(closes, [null, 101, null, 103])
  const [line] = comparisons([{ code: '000123', name: '비교', closes }], 101, 1)
  assert.deepEqual(line.prices, closes)
  assert.deepEqual(rollingComparison([1, 2, 3, 4], closes, 2, 'correlation'), [
    null,
    null,
    null,
    null,
  ])
})
