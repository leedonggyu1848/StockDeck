import test from 'node:test'
import assert from 'node:assert/strict'
import { initialWorkspace } from '../src/workspace/state.ts'
import { samsung } from '../src/market/catalog.ts'
import { marketBars } from '../src/market/history.ts'
import { statistics } from '../src/chart/analysis/stats.ts'
import { resource } from '../src/market/data.ts'
import { project } from '../src/chat/project.ts'
import { readResource, parseStamp, stamp } from '../src/chat/chartData.ts'
import { requestSchema } from '../src/chat/protocol.ts'

const signal = new AbortController().signal
const q = (kind, subject = '', n = null) => ({
  kind,
  subject,
  count: n,
  until: null,
  interval: null,
})
test('차트 주기와 이전 구간·가격 기준을 유지하고 원문·메모·세션 정보는 전달하지 않는다', async () => {
  const state = initialWorkspace()
  const chart = state.panels['tab-chart']
  chart.offset = 25
  chart.count = 145
  chart.interval = '주'
  chart.display = { ...chart.display, adjusted: false }
  state.panels['tab-chat'].draft = 'private'
  state.panels['tab-chat'].questions = [{ stock: samsung, text: 'private' }]
  chart.drawings = [
    {
      code: samsung.code,
      interval: '주',
      kind: 'note',
      text: 'private',
      start: { time: 1, price: 100 },
      end: { time: 1, price: 100 },
    },
  ]
  const { context, query } = project(state, samsung)
  requestSchema.parse({ question: '검사', context, session: null })
  const { result: data } = await query(q('chart'), signal)
  const bars = marketBars(samsung, '주', false).slice(-170, -25)
  assert.deepEqual(data.stats, statistics(bars))
  assert.equal(data.rows.at(-1)[0], data.to)
  assert.equal(data.to, '2026-06-08')
  assert.equal(data.through, '2026-06-12')
  assert.equal(context.charts[0].to, data.through)
  assert.match(data.source, /예시 원주가/)
  assert.ok(data.sampled && data.rows.length <= 64)
  assert.ok(data.rows.some((row) => row[2] === data.stats.high))
  assert.ok(data.indicators.some((item) => item.key === 'macd'))
  assert.ok(
    !JSON.stringify([context, data, await query(q('workspace'), signal)]).includes('private'),
  )
})
test('차트 선택은 최대 8개이며 제외한 탭은 작업공간이나 후속 차트 조회에 사용하지 않는다', async () => {
  const state = initialWorkspace()
  const chart = state.panels['tab-chart']
  const ids = Array.from({ length: 10 }, (_, i) => 'tab-' + i)
  for (const [i, id] of ids.entries())
    state.panels[id] = { ...chart, interval: i === 9 ? '월' : '주', count: 40 + i }
  state.layout = { kind: 'group', tabs: ids, active: 'tab-9' }
  state.current = 'tab-9'
  const full = project(state, samsung)
  assert.equal(full.context.charts.length, 8)
  assert.equal(full.context.charts[0].count, 49)
  const choice = project(state, samsung, 'tab-9', ['tab-2', 'tab-2', 'tab-removed'])
  assert.equal(choice.context.charts.length, 1)
  assert.equal(choice.context.charts[0].count, 42)
  const layout = await choice.query(q('workspace'), signal)
  assert.deepEqual(layout.panels, [{ kind: 'chart' }])
  const chartResult = await choice.query(q('chart'), signal)
  assert.equal(chartResult.result.interval, '주')
  assert.equal(chartResult.result.count, 42)
  const empty = project(state, samsung, 'tab-9', [])
  assert.deepEqual(empty.context.charts, [])
  assert.equal((await empty.query(q('chart'), signal)).result.interval, '일')
})

test('모의 데이터에 실시간 시세를 섞지 않고 요청한 회사 정보와 전략만 제공한다', async () => {
  const { query } = project(initialWorkspace(), samsung)
  assert.equal((await query(q('search', '하이닉스'), signal))[0].code, '000660')
  for (const kind of [
    'quote',
    'financials',
    'profile',
    'quarters',
    'flows',
    'filings',
    'backtest',
    'candles',
  ]) {
    const value = await query(q(kind, '000660', 4), signal)
    assert.equal(value.code, '000660')
    assert.equal(value.mode, 'demo')
    assert.ok(value.result)
  }
  await assert.rejects(query(q('price'), signal), /실시간/)
  await assert.rejects(query(q('quote', '../'), signal), /종목/)
  assert.throws(() => parseStamp('2026-02-30'))
  assert.equal(stamp(parseStamp('2026-12-01T09:50'), '5분'), '2026-12-01T09:50+09:00')
})
test('시세 로딩 중 AI 조회만 취소해도 기존 화면의 자료 구독은 유지된다', async () => {
  const controller = new AbortController()
  let complete
  const source = resource(
    () =>
      new Promise((r) => {
        complete = r
      }),
  )
  const first = readResource(source, controller.signal)
  const second = readResource(source, signal)
  controller.abort()
  await assert.rejects(first, { name: 'AbortError' })
  assert.ok(source.active())
  complete(3)
  assert.equal(await second, 3)
  assert.ok(!source.active())
})

test('하이킨 아시의 지표·표시봉과 실제 구간 통계·백테스트를 구분한다', async () => {
  const state = initialWorkspace()
  const base = project(state, samsung)
  const chart = state.panels['tab-chart']
  const synthetic = project(
    {
      ...state,
      panels: {
        ...state.panels,
        'tab-chart': { ...chart, display: { ...chart.display, type: '하이킨 아시' } },
      },
    },
    samsung,
  )
  const request = q('chart')
  const { result: actual } = await base.query(request, signal)
  const { result: shown } = await synthetic.query(request, signal)
  assert.deepEqual(shown.stats, actual.stats)
  assert.notEqual(shown.displayStats.open, actual.stats.open)
  assert.notEqual(shown.rows.at(-1)[4], actual.rows.at(-1)[4])
  assert.deepEqual(
    (await synthetic.query(q('backtest'), signal)).result.results,
    (await base.query(q('backtest'), signal)).result.results,
  )
})
test('시점 조회에 기준일 뒤 거래가 포함된 주봉을 쓰지 않는다', async () => {
  const { query } = project(initialWorkspace(), samsung)
  const { result } = await query({ ...q('candles'), interval: '주', until: '2026-11-25' }, signal)
  assert.equal(result.to, '2026-11-16')
  assert.equal(result.through, '2026-11-20')
})

test('공개일 기준의 연간 실적과 해당 거래일 종가로 가치평가를 조회한다', async () => {
  const { query } = project(initialWorkspace(), samsung)
  const { result } = await query(q('valuation'), signal)
  const [now] = result.rows
  assert.equal(now.price, samsung.price)
  assert.equal(now.year, 2025)
  assert.ok(Math.abs(now.per - 14.2) < 1e-10)
  assert.ok(Math.abs(now.pbr - 1.3) < 1e-10)
  const past = await query({ ...q('valuation', '', 2), until: '2026-03-30' }, signal)
  assert.equal(past.result.rows.length, 2)
  assert.equal(past.result.rows[1].year, 2024)
  assert.ok(past.result.rows[1].disclosed <= past.result.rows[1].date)
})
test('시장 순위는 해당 시장의 최신 종목만 정렬하며 없는 데이터와 과거 순위를 만들지 않는다', async () => {
  const { query } = project(initialWorkspace(), samsung)
  const result = await query(q('ranking', '코스피 하락률', 3), signal)
  assert.equal(result.rows.length, 3)
  assert.equal(result.mode, 'demo')
  assert.ok(result.rows.every((r) => r.market === 'KOSPI'))
  assert.ok(result.rows[0].changePct <= result.rows[1].changePct)
  const top = await query(q('ranking', '시가총액', 1), signal)
  assert.equal(top.rows[0].code, '005930')
  await assert.rejects(query(q('ranking', '거래대금'), signal), /없어요/)
  await assert.rejects(query({ ...q('ranking', '시가총액'), until: '2026-11-30' }, signal), /최신/)
  const help = await query(q('help'), signal)
  assert.ok(help.features.some((name) => name.includes('전략 실험실')))
})

test('자료 기준일은 화면과 최신 저장일을 구분하고 원본 오류와 인증 정보를 전달하지 않는다', async (t) => {
  const { initializeMarket } = await import('../src/market/data.ts')
  const demo = await project(initialWorkspace(), samsung).query(q('status'), signal)
  assert.equal(demo.mode, 'demo')
  assert.equal(demo.latest, '2026-11-30')
  const oldest = Date.UTC(2025, 0, 1)
  const latest = Date.UTC(2026, 11, 18)
  initializeMarket({ period: { oldest, latest }, hasToss: false })
  t.mock.method(globalThis, 'fetch', async (url) => {
    assert.equal(url, '/api/v1/status')
    return Response.json({
      oldest,
      latest: Date.UTC(2026, 11, 21),
      sessions: 428,
      sync: { running: false, error: 'private' },
      bytes: 1234,
      secret: 'private',
    })
  })
  const live = { ...samsung, quote: { time: latest } }
  const { query } = project(initialWorkspace(), live)
  const result = await query(q('status'), signal)
  assert.equal(result.screen.through, '2026-12-18')
  assert.equal(result.database.through, '2026-12-21')
  assert.equal(result.refreshNeeded, true)
  assert.equal(result.sync, '오류로 중단')
  assert.doesNotMatch(JSON.stringify(result), /private|bytes/)
})
test('과거 수급·공시 조회는 기준일을 지키고 실패와 자료 없음을 따로 표시한다', async () => {
  const { sourceLabel } = await import('../src/chat/project.ts')
  const { query } = project(initialWorkspace(), samsung)
  const until = '2026-10-30'
  const stocks = await query({ ...q('flows'), until }, signal)
  assert.equal(stocks.result.rows[0].date, until)
  const filings = await query({ ...q('filings'), until }, signal)
  assert.deepEqual(
    filings.result.rows.map((item) => item.date),
    ['2026-02-28'],
  )
  const empty = await query({ ...q('filings'), until: '2026-02-27' }, signal)
  assert.match(sourceLabel(q('filings'), empty, samsung), /자료 없음/)
  assert.match(sourceLabel(q('price'), { error: 'private' }, samsung), /조회 실패/)
  assert.equal(sourceLabel(q('help'), {}, samsung), '기능 안내')
  assert.match(
    sourceLabel(q('quote'), await query(q('quote'), signal), samsung),
    /예시 데이터 · 2026-11-30/,
  )
})
