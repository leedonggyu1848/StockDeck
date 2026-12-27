import test from 'node:test'
import assert from 'node:assert/strict'
import { installCatalog, findListing } from '../src/market/catalog.ts'
import { initializeMarket } from '../src/market/data.ts'
import { dayMs } from '../src/market/series.ts'
import { initialWorkspace } from '../src/workspace/state.ts'
import { project, sourceLabel } from '../src/chat/project.ts'
import { verifyAnswer } from '../src/chat/verification.ts'

const oldest = Date.UTC(2024, 0, 2)
const latest = oldest + 2 * dayMs
const period = { oldest, latest }
installCatalog([
  {
    name: '테스트기업',
    code: '0001A0',
    market: 'KOSPI',
    time: latest,
    price: 120,
    previous: 110,
    capitalization: 10,
    volume: 1200,
    amount: 144000,
    shares: 1000,
  },
])
const stock = findListing('0001A0')
const read = async (kind, until = null, count = 3) => {
  const query = { kind, interval: null, count, until, subject: stock.code }
  const data = await project(initialWorkspace(), stock).query(query, AbortSignal.timeout(3000))
  return { query, ref: 1, data }
}
test('KRX 일봉과 시장 기준의 거래일을 대조해 누락된 날짜를 건너뛰지 않는다', async (t) => {
  initializeMarket({ period, hasToss: false })
  const bars = [100, 110, 120].map((close, i) => ({
    time: oldest + i * dayMs,
    open: 100,
    high: 125,
    low: 90,
    close,
    volume: 1200,
  }))
  t.mock.method(globalThis, 'fetch', async (url) => {
    if (url.includes('benchmarks?'))
      return Response.json({
        KOSPI: [
          { time: oldest, close: 1100 },
          { time: latest, close: 1110 },
        ],
      })
    assert.match(url, /0001A0\/candles\?/)
    return Response.json(bars)
  })
  const item = await read('candles')
  assert.match(project(initialWorkspace(), stock).context.charts[0].source, /^KRX 원주가/)
  assert.equal(item.data.result.venue, 'KRX')
  assert.match(item.data.result.source, /^원주가/)
  assert.match(
    sourceLabel(item.query, item.data, stock),
    /KRX · 원주가.*일봉 3개 · 2024-01-02 ~ 2024-01-04/,
  )
  const change = item.data.result.metrics.returns[0]
  assert.equal(change.baseClose, 110)
  assert.equal(change.comparisons[0].name, 'KOSPI 동일가중')
  assert.equal(change.comparisons[0].returnPct, null)
  assert.equal(change.comparisons[0].excessPp, null)
  const past = await read('candles', '2024-01-03')
  assert.equal(past.data.result.metrics.close, 110)
  assert.match(past.data.result.warning, /시장 비교 자료 없음/)
})
test('토스 과거 수급의 종료일과 주 단위를 보존하고 같은 기간의 원본 요청을 재사용한다', async (t) => {
  initializeMarket({ period, hasToss: true })
  const fetch = t.mock.method(globalThis, 'fetch', async (path) => {
    const url = new URL(path, 'http://localhost')
    assert.equal(url.pathname, '/api/v1/stocks/0001A0/flows')
    assert.equal(Number(url.searchParams.get('latest')), latest)
    assert.equal(Number(url.searchParams.get('oldest')), latest - 45 * dayMs)
    return Response.json({
      investors: { records: [], unit: 'SHARES' },
      warnings: ['일부 누락'],
      records: [
        { time: oldest, foreign: 20, retail: null, institute: -20 },
        { time: latest, foreign: 100, retail: -60, institute: -40 },
        { time: latest + dayMs, foreign: 10000, retail: -20, institute: 20 },
      ],
    })
  })
  const [item, one] = await Promise.all([
    read('flows', '2024-01-04', 5),
    read('flows', '2024-01-04', 1),
  ])
  assert.equal(fetch.mock.calls.length, 1)
  assert.equal(one.data.result.totals.foreign, 100)
  assert.equal(item.data.result.totals.foreign, 120)
  assert.equal(item.data.result.totals.retail, null)
  assert.match(sourceLabel(item.query, item.data, stock), /2거래일 · 순매수 주 · 일부 자료 주의/)
  const review = verifyAnswer(
    { markdown: '2거래일 외국인 120주, 기관 -60주. 개인 0주.', blocks: [] },
    [item, { ...one, ref: 2 }],
  )
  assert.equal(review.match, 2)
  assert.equal(review.unknown, 1)
  const [periodSource, daySource] = review.sources.map((source) => source.lines.join(' '))
  assert.match(periodSource, /외국인 합계 120주/)
  assert.match(periodSource, /개인 합계 확인 불가/)
  assert.doesNotMatch(periodSource, /개인 (?:합계 )?-60주/)
  assert.match(daySource, /개인 -60주/)
  assert.doesNotMatch(daySource, /합계 확인 불가/)
  const incomplete = verifyAnswer(
    { markdown: '개인 -60주.\n2거래일 개인 0주.\n마지막 거래일 개인 -60주.', blocks: [] },
    [item],
  )
  assert.equal(incomplete.unknown, 2)
  assert.equal(incomplete.match, 1)
})
test('OpenDART 정정공시가 더 늦어도 최신 회계연도와 그 시점에 공개된 전년도 수치를 연결한다', async (t) => {
  initializeMarket({ period, hasToss: false })
  const row = {
    year: 2023,
    sales: 1250,
    profit: 100,
    margin: 8,
    receipt: '20240315001234',
    consolidated: true,
    time: Date.UTC(2024, 2, 15),
  }
  t.mock.method(globalThis, 'fetch', async () =>
    Response.json({
      updated: latest,
      warning: null,
      data: [
        row,
        { ...row, year: 2022, sales: 950, receipt: '20230315001234', time: Date.UTC(2023, 2, 15) },
        { ...row, year: 2022, sales: 1000, receipt: '20240401001234', time: Date.UTC(2024, 3, 1) },
      ],
    }),
  )
  const past = await read('financials', '2024-03-20', 1)
  assert.equal(past.data.result.yoy.sales.base, 950)
  const corrected = await read('financials', '2024-04-10', 1)
  assert.equal(corrected.data.result.rows[0].year, 2023)
  assert.equal(corrected.data.result.yoy.sales.growthPct, 25)
  const review = verifyAnswer(
    { markdown: '2023년 연간 매출 증가율 25% [근거 1](/source/1)', blocks: [] },
    [corrected],
  )
  assert.equal(review.match, 1)
  assert.equal(review.sources[0].receipt, row.receipt)
})
