import { setImmediate as nextTurn } from 'node:timers/promises'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { installCatalog, searchStocks, findListing } from '../src/market/catalog.ts'
import {
  getBars,
  sessionRefreshTime,
  resource,
  resources,
  initializeMarket,
} from '../src/market/data.ts'
import { dayMs } from '../src/market/series.ts'
import { marketBars, alignHistory, annualHistory, actions } from '../src/market/history.ts'
import { eventsFor } from '../src/chart/events/events.ts'
import { defaultEvents } from '../src/chart/events/model.ts'
import { initialWorkspace } from '../src/workspace/state.ts'
import { serialize, deserialize } from '../src/workspace/storage.ts'
import { chartState, defaultDisplay, restoreChart } from '../src/chart/model.ts'
import { marketOverview, ranks } from '../src/market/rankings.ts'

test('시장 상위 목록은 보관 종목과 미제공 등락률을 빼고 0과 동률을 보존한다', () => {
  const stocks = [1, 0, null, -4, 1, 6].map((rate, i) => ({
    code: String(i),
    archived: i === 5,
    market: i === 3 ? 'KOSDAQ' : 'KOSPI',
    price: 100,
    previous: 100,
    quote: { rate, amount: 5 - i, volume: i + 1 },
  }))
  const { rows, counts } = marketOverview(stocks, '전체', '상승률')
  assert.deepEqual(counts, { up: 2, flat: 1, down: 1, missing: 1, idle: 0 })
  assert.deepEqual(
    rows.map((s) => s.code),
    ['0', '4', '1', '3'],
  )
  assert.deepEqual(ranks(rows, '상승률'), [1, 1, 3, 4])
  assert.deepEqual(
    marketOverview(stocks, 'KOSPI', '거래량').rows.map((s) => s.code),
    ['4', '2', '1', '0'],
  )
  assert.equal(marketOverview(stocks, '전체', '하락률').rows[0].code, '3')
  assert.equal(marketOverview(stocks, 'KOSDAQ', '거래대금').rows[0].code, '3')
})

test('거래량이 0인 종목은 검색과 거래량 목록에서 찾을 수 있고 보합·등락 순위에서는 제외한다', () => {
  const stocks = [0, null, 0, 1].map((rate, i) => ({
    code: String(i),
    market: 'KOSPI',
    quote: { rate, volume: i },
  }))
  const base = marketOverview(stocks, '전체', '기본')
  assert.deepEqual(base.counts, { up: 1, flat: 1, down: 0, missing: 1, idle: 1 })
  assert.equal(base.rows.length, 4)
  assert.equal(marketOverview(stocks, '전체', '거래량').rows.at(-1).code, '0')
  assert.deepEqual(
    marketOverview(stocks, '전체', '상승률').rows.map((v) => v.code),
    ['3', '2'],
  )
  assert.deepEqual(
    marketOverview(stocks, '전체', '하락률').rows.map((v) => v.code),
    ['2', '3'],
  )
})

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
  initializeMarket({ period: { oldest: start, latest: start + dayMs }, hasToss: false })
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
  await nextTurn()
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
  await nextTurn()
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

test('토스 연결 뒤 새 차트와 이전 기본 차트는 수정주가로 열고 직접 고른 원주가는 보존한다', async (t) => {
  const { chartSummary } = await import('../src/chat/chartData.ts')
  const { workspacePresets } = await import('../src/workspace/presets.ts')
  const { selectPricing } = await import('../src/chart/options.ts')
  const { priceSource, sourceLabel } = await import('../src/market/data.ts')
  const { intervals } = await import('../src/market/series.ts')
  const range = { oldest: 0, latest: dayMs }
  const quote = { code: '000777', name: '테스트', market: 'KOSPI', time: dayMs }
  installCatalog([quote])
  const stock = findListing(quote.code)
  initializeMarket({ period: range, hasToss: false })
  t.after(() => initializeMarket({ period: range, hasToss: false }))
  const legacy = initialWorkspace()
  const chart = legacy.panels['tab-chart']
  assert.equal(chart.display.adjusted, false)
  chart.count = 60
  chart.display.type = '영역'
  const saved = serialize(legacy)
  initializeMarket({ period: range, hasToss: true })
  assert.equal(chartState(stock).display.adjusted, true)
  assert.equal(defaultDisplay(stock).adjusted, true)
  const restored = deserialize(saved).panels['tab-chart']
  assert.equal(restored.display.type, '영역')
  assert.equal(restored.count, 60)
  assert.equal(restored.display.adjusted, true)
  assert.equal(restoreChart({ ...chart, display: undefined }, stock).display.adjusted, true)
  for (const interval of intervals) {
    assert.equal(sourceLabel(interval, restored.display), '수정주가')
    assert.match(chartSummary({ ...restored, interval }).source, /수정주가/)
  }
  for (const { state } of workspacePresets(stock, 'dark')) {
    for (const panel of Object.values(state.panels)) {
      if (panel.kind === 'chart') assert.equal(panel.display.adjusted, true)
    }
  }
  for (const unified of [false, true]) {
    const display = { ...chart.display, adjusted: false, unified }
    const raw = restoreChart({ ...chart, display }, stock).display
    assert.deepEqual(raw, { ...display, unified: true })
    assert.equal(
      priceSource(stock.code, '일', raw),
      priceSource(stock.code, '일', { adjusted: false, unified: true }),
    )
  }
  const explicit = selectPricing(restored.display, 'krx-raw')
  const pinned = restoreChart({ ...chart, display: JSON.parse(JSON.stringify(explicit)) }, stock)
  assert.deepEqual(pinned.display, explicit)
  assert.equal(sourceLabel('일', pinned.display, stock), 'KRX 원주가')
  assert.equal(sourceLabel('1분', pinned.display, stock), '토스 통합 원주가')
  assert.notEqual(
    priceSource(stock.code, '일', pinned.display),
    priceSource(stock.code, '일', { adjusted: false, unified: true }),
  )
  assert.equal(selectPricing(explicit, 'toss-raw').keepKrx, undefined)
  assert.equal(selectPricing(explicit, 'toss-adjusted').keepKrx, undefined)
  assert.equal(restoreChart({ ...chart, display: { ...explicit, keepKrx: 'false' } }, stock), null)
  const source = priceSource(stock.code, '일', true)
  t.mock.method(globalThis, 'fetch', async (path) => {
    const params = new URL(path, 'http://localhost').searchParams
    assert.equal(params.get('adjusted'), 'true')
    return Response.json(Number(params.get('oldest')) === 0 ? [{ time: dayMs, close: 100 }] : [])
  })
  source.load()
  await nextTurn()
  assert.equal(marketBars(stock, '일').at(-1).close, 100)
  initializeMarket({ period: range, hasToss: false })
  const disconnected = restoreChart({ ...restored, interval: '5분' }, stock)
  assert.equal(disconnected.interval, '일')
  assert.equal(sourceLabel(disconnected.interval, disconnected.display), '원주가')
  initializeMarket({ period: range, hasToss: true })
  assert.equal(restoreChart(disconnected, stock).display.adjusted, true)
})

test('요청 실패는 명시적으로 노출하고 재시도할 수 있다', async () => {
  let calls = 0
  const source = resource(async () => {
    if (calls++ === 0) throw Error('실패')
    return [1]
  })
  source.load()
  await nextTurn()
  assert.equal(source.read().error, '실패')
  source.load()
  await nextTurn()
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

test('통합시세 분봉은 한국 장전부터 같은 날로 묶고 조회 구간과 수정 여부를 구분한다', async (t) => {
  const { priceSource, seriesPeriod } = await import('../src/market/data.ts')
  const { day, clock } = await import('../src/market/format.ts')
  const { bucket } = await import('../src/market/series.ts')
  const start = Date.UTC(2026, 0, 5)
  const before = start - 60 * 60_000
  assert.equal(day(before), '2026.01.05')
  assert.equal(clock(before), '08:00')
  assert.equal(bucket(before, '일'), bucket(start, '일'))
  assert.equal(bucket(before, '주'), bucket(start, '주'))
  const dates = { oldest: start, latest: start + 7 * dayMs }
  initializeMarket({ period: { oldest: start, latest: start }, hasToss: true })
  const calls = []
  t.mock.method(globalThis, 'fetch', async (path) => {
    const url = new URL(path, 'http://localhost')
    calls.push(url)
    const day = Number(url.searchParams.get('oldest')) - 60 * 60_000
    return Response.json(
      [0, 1, 5].map((i) => ({
        time: day + i * 60_000,
        open: 10,
        close: 11,
        low: 9,
        high: 11,
        volume: 50,
      })),
    )
  })
  const source = priceSource('005930', '5분', false, dates)
  assert.equal(priceSource('005930', '1시간', false, dates), source)
  assert.notEqual(priceSource('005930', '5분', true, dates), source)
  assert.deepEqual(seriesPeriod('1분', false, dates), dates)
  source.load()
  await nextTurn()
  assert.equal(calls.length, 2)
  assert.equal(calls[0].searchParams.get('adjusted'), 'false')
  assert.equal(Number(calls[1].searchParams.get('oldest')), dates.latest)
  assert.equal(source.read().data.get('1분').length, 6)
  assert.equal(source.read().data.get('5분')[0].volume, 100)
  assert.equal(source.read().data.get('1시간')[0].time, before)
  initializeMarket({ period: dates, hasToss: false })
})

test('일별 투자자 수급은 주 단위로 누적하고 미공개 잔고를 0이나 전날 값으로 채우지 않는다', async () => {
  const { calculate } = await import('../src/chart/indicators.ts')
  const { definition } = await import('../src/chart/studies/registry.ts')
  const { defaultStudy } = await import('../src/chart/studies/config.ts')
  const first = Date.UTC(2026, 0, 5)
  const bars = [0, 1, 2].map((i) => ({
    time: first + i * dayMs,
    open: 10,
    close: 10,
    high: 10,
    low: 10,
    volume: 2,
  }))
  const rows = [
    { time: first, foreign: -20, credit: 12000 },
    { time: first + dayMs, foreign: 5, credit: null },
  ]
  const studies = ['foreigner', 'credit', 'loan', 'amount', 'cap'].map((id) =>
    defaultStudy(definition(id)),
  )
  const stock = { code: '005930', quote: {}, price: 10, capitalization: 20 }
  const values = calculate(bars, studies, stock, '일', undefined, rows)
  assert.deepEqual(values[0].lines[0], [-20, -15, null])
  assert.deepEqual(values[1].lines[0], [12000, null, null])
  assert.deepEqual(
    values.map((m) => m.def.unit),
    ['주', '주', '억', '억', '억'],
  )
  assert.deepEqual(values[3].lines[0], [null, null, null])
  assert.deepEqual(values[4].lines[0], [null, null, null])
  const intraday = calculate(bars, studies, stock, '5분', undefined, rows)
  assert.deepEqual(intraday[0].lines[0], [null, -20, -15])
})

test('장중 갱신은 한국 평일 장전 거래부터 장후 마감 직후까지 동작한다', () => {
  for (const [date, ok] of [
    ['2026-12-21T07:59', false],
    ['2026-12-21T08:00', true],
    ['2026-12-21T20:01', true],
    ['2026-12-21T20:02', false],
    ['2026-12-20T10:05', false],
  ]) {
    const tick = Date.parse(date + ':05+09:00')
    assert.equal(sessionRefreshTime(tick) === tick, ok)
  }
})

test('최근 4분기 합계는 회계 기준과 연속성을 검사하고 늦은 접수와 누락값을 유지한다', async () => {
  const { trailingEarnings } = await import('../src/market/earnings.ts')
  const reports = [3, 4, 1, 2, 3].map((quarter, i) => ({
    quarter,
    year: i < 2 ? 2024 : 2025,
    consolidated: true,
    time: i === 1 ? 7 : i,
    sales: 100,
    profit: 5,
    net: i === 0 ? null : 6,
  }))
  const [first, last] = trailingEarnings(reports)
  assert.equal(first.time, 7)
  assert.equal(first.sales, 400)
  assert.equal(first.margin, 5)
  assert.equal(first.net, null)
  assert.equal(last.net, 24)
  assert.deepEqual(trailingEarnings(reports.filter((r) => r.quarter !== 1)), [])
  reports[1].consolidated = false
  assert.deepEqual(trailingEarnings(reports), [])
})

test('배당 및 주식 수 변경 결정의 공시 제목과 일반 회사분할을 구분한다', async () => {
  const { filingKind } = await import('../src/chart/events/events.ts')
  assert.equal(filingKind('현금ㆍ현물배당결정'), '배당')
  assert.equal(filingKind('[기재정정]주식분할결정'), '분할')
  assert.equal(filingKind('주식 병합 결정'), '분할')
  assert.equal(filingKind('회사분할결정'), '공시')
  assert.equal(filingKind('배당기준일안내'), '공시')
})

test('수정주가에 KRX 일봉이 덜 채워진 주의 거래대금은 부분합으로 대체하지 않는다', async () => {
  const { aggregate } = await import('../src/market/series.ts')
  const first = Date.UTC(2026, 0, 5)
  const daily = [0, 1, 2].map((i) => ({
    time: first + i * dayMs,
    endTime: first + i * dayMs,
    open: 102,
    close: 104,
    high: 107,
    low: 99,
    volume: 500,
  }))
  const a = { ...daily[0], amount: 100, cap: 200, shares: 10 }
  const b = { ...daily[2], amount: 300, cap: 800, shares: 40 }
  const [partial] = aggregate([a, daily[1]], '주')
  assert.equal(partial.amount, undefined)
  assert.equal(partial.cap, undefined)
  const [last] = aggregate([a, daily[1], b], '주')
  assert.equal(last.amount, undefined)
  assert.equal(last.cap, 800)
  assert.equal(last.shares, 40)
})

test('국내 시장 일정의 평일 휴장, 특별 개장과 마지막 분봉 갱신을 반영한다', () => {
  const date = '2026-12-21'
  const moment = (hh) => Date.parse(date + 'T' + hh + ':00+09:00')
  const schedule = {
    date,
    integrated: {
      regularMarket: { startTime: date + 'T10:00:00+09:00', endTime: date + 'T16:30:00+09:00' },
      preMarket: null,
      afterMarket: null,
    },
  }
  assert.equal(sessionRefreshTime(moment('09:30'), schedule), 0)
  assert.equal(sessionRefreshTime(moment('10:10'), schedule), moment('10:09') + 5000)
  assert.equal(sessionRefreshTime(moment('10:10') + 5000, schedule), moment('10:10') + 5000)
  assert.equal(sessionRefreshTime(moment('16:31'), schedule), moment('16:30') + 5000)
  assert.equal(sessionRefreshTime(moment('22:35'), schedule), moment('16:31') + 5000)
  assert.equal(sessionRefreshTime(moment('12:30'), { date, integrated: null }), 0)
  assert.equal(sessionRefreshTime(moment('07:59')), 0)
  assert.equal(sessionRefreshTime(moment('23:30')), moment('20:01') + 5000)
  assert.equal(sessionRefreshTime(moment('13:30') - dayMs), 0)
})

test('최근 1년을 벗어난 공시만 한국 날짜에 맞춰 연도별로 조회한다', async () => {
  const { recentFilingStart: start, filingArchives } = await import('../src/market/data.ts')
  const years = (a, b) => filingArchives('000123', a, b).map(({ year }) => year)
  const previous = new Date(start - dayMs).getUTCFullYear()
  assert.deepEqual(years(start - 3600000, start + dayMs), [])
  assert.deepEqual(years(start - dayMs, start + 2 * dayMs), [previous])
  const from = Date.UTC(previous - 2, 11, 31)
  assert.deepEqual(years(from, from + dayMs), [previous - 1, previous - 2])
  assert.deepEqual(years(Date.UTC(1997, 0, 1), Date.UTC(1999, 0, 1)), [1999])
  assert.deepEqual(years(Date.UTC(1997, 0, 1), Date.UTC(1998, 0, 1)), [])
})

test('통합 일·주·월봉은 KRX 기간과 관계없이 전체 이력을 공유하고 오늘만 갱신한다', async (t) => {
  const { priceSource, seriesPeriod, today, recentMinutes } = await import('../src/market/data.ts')
  const krx = { oldest: today - 30 * dayMs, latest: today - dayMs }
  initializeMarket({ period: krx, hasToss: true })
  assert.deepEqual(seriesPeriod('일', false), krx)
  assert.deepEqual(seriesPeriod('1시간', true), recentMinutes)
  const raw = { adjusted: false, unified: true }
  const source = priceSource('123456', '일', raw)
  for (const interval of ['일', '주', '월']) {
    assert.deepEqual(seriesPeriod(interval, true), { oldest: 0, latest: today })
    assert.equal(priceSource('123456', interval, raw), source)
  }
  const calls = []
  t.mock.method(globalThis, 'fetch', async (path) => {
    const params = new URL(path, 'http://localhost').searchParams
    const oldest = Number(params.get('oldest'))
    const latest = Number(params.get('latest'))
    calls.push({ oldest, latest })
    assert.equal(params.has('history'), oldest === 0)
    return Response.json([{ time: latest, open: 1, close: 1, high: 1, low: 1, volume: 1 }])
  })
  source.load()
  await nextTurn()
  assert.deepEqual(calls, [
    { oldest: today - 364 * dayMs, latest: today },
    { oldest: 0, latest: today - 365 * dayMs },
  ])
  const count = calls.length
  source.refresh()
  await nextTurn()
  assert.deepEqual(calls.slice(count), [{ oldest: today, latest: today }])
  for (const interval of ['일', '주', '월']) {
    assert.equal(source.read().data.get(interval).length, count)
  }
})

test('초기화한 시장 범위와 토스 연결에 따라 종목별 수급 캐시를 공유한다', (t) => {
  const period = { oldest: 100 * dayMs, latest: 200 * dayMs }
  initializeMarket({ period, hasToss: false })
  t.after(() => initializeMarket({ period, hasToss: false }))
  const stock = resources('000991')
  assert.equal(stock.flowSource(0, 'credit'), stock.flows)
  initializeMarket({ period, hasToss: true })
  assert.equal(stock.flowSource(), stock.flows)
  assert.equal(stock.flowSource(0, 'credit'), stock.flowSource(0, 'credit'))
  assert.notEqual(stock.flowSource(0, 'credit'), stock.flowSource(0, 'lending'))
  assert.notEqual(stock.flowSource(0, 'credit'), stock.flowSource(undefined, 'credit'))
  assert.notEqual(stock.flowSource(0, 'credit'), resources('000992').flowSource(0, 'credit'))
})

test('수급 조회는 필요한 항목만 선택하고 양 끝 포함 3660일씩 누락과 중복 없이 합친다', async (t) => {
  const { fetchFlows } = await import('../src/market/flowHistory.ts')
  const { indicatorFlowKinds, groups } = await import('../src/company/indicators.ts')
  const { indicatorPeriod } = await import('../src/company/useIndicatorData.ts')
  const kinds = indicatorFlowKinds(groups['핵심 지표'])
  assert.equal(kinds, 'credit,investor')
  assert.equal(indicatorFlowKinds(groups['성장성']), '')
  assert.equal(indicatorFlowKinds(groups['수급']), 'credit,investor,lending,short')
  const candles = Array.from({ length: 8000 }, (_, n) => ({ time: n * dayMs }))
  const period = indicatorPeriod(candles, 1)
  assert.equal(period.oldest, period.start - 374 * dayMs)
  assert.equal(period.latest, 7999 * dayMs)
  assert.equal(indicatorPeriod(candles, 0).oldest, 0)
  let calls = []
  t.mock.method(globalThis, 'fetch', async (path) => {
    const query = new URL(path, 'http://local').searchParams
    const a = Number(query.get('oldest')) / dayMs,
      b = Number(query.get('latest')) / dayMs
    calls.push([a, b, query.get('kinds')])
    const records = Array.from({ length: b - a + 1 }, (_, i) => ({ time: (a + i) * dayMs }))
    return Response.json({
      records: [...records, records.at(-1), { time: (b + 1) * dayMs }],
      investors: { unit: 'SHARES', records: [{ time: b * dayMs }] },
      warnings: ['경고'],
      failedKinds: ['credit'],
    })
  })
  for (const days of [3659, 3660, 3661, 3666, 8000]) {
    calls = []
    const result = await fetchFlows('005930', { oldest: 0, latest: (days - 1) * dayMs }, kinds)
    assert.equal(calls.length, Math.ceil(days / 3660))
    assert.ok(calls.every(([a, b, k]) => b - a < 3660 && a >= 0 && b < days && k === kinds))
    assert.deepEqual(result.records, candles.slice(0, days))
    assert.deepEqual(result.warnings, ['경고'])
    assert.deepEqual(result.failedKinds, ['credit'])
    assert.equal(result.investors.records[0].time, (days - 1) * dayMs)
  }
})

test('시총 순위는 조회 구간과 전년 비교분만 받고 넓은 캐시를 재사용한다', async (t) => {
  const { indicatorPeriod } = await import('../src/company/useIndicatorData.ts')
  const { changeAt, history } = await import('../src/company/indicators.ts')
  const bars = Array.from({ length: 2400 }, (_, i) => ({
    time: i * dayMs,
    close: 100,
    volume: 100,
    shares: 10000,
  }))
  const all = bars.map(({ time }, i) => [time, ((i * 7) % 359) + 1])
  const calls = []
  t.mock.method(globalThis, 'fetch', async (path) => {
    const p = new URL(path, 'http://local').searchParams
    const a = Number(p.get('oldest')),
      b = Number(p.get('latest'))
    calls.push([a, b])
    return Response.json(all.filter(([time]) => time >= a && time <= b))
  })
  const cache = resources('001812').capitalRanks
  const full = indicatorPeriod(bars, 0),
    five = indicatorPeriod(bars, 5),
    short = indicatorPeriod(bars, 1)
  const source = cache(five)
  source.load()
  assert.equal(cache(short), source)
  await nextTurn()
  assert.equal(cache(short), source)
  assert.notEqual(cache(full), source)
  assert.deepEqual(calls, [[five.oldest, five.latest]])
  const rows = (range, data) =>
    history({
      bars: range.bars,
      annual: [],
      start: short.start,
      basis: 'TTM',
      ranks: new Map(data),
    })
  const changes = rows(short, source.read().data).map((r) => changeAt(r, 'rank'))
  assert.ok(changes.every((n) => n !== null))
  assert.deepEqual(
    changes,
    rows(full, all).map((r) => changeAt(r, 'rank')),
  )
})

test('통합 일봉 미리보기와 분석 데이터를 분리하고 앞 이력을 합쳐 주·월·체크섬을 복원한다', async (t) => {
  const { priceSource, today } = await import('../src/market/data.ts')
  const { aggregate } = await import('../src/market/series.ts')
  const { seriesChecksum } = await import('../src/chart/analysis/selection.ts')
  const all = Array.from({ length: 1240 }, (_, i) => ({
    time: today - (1239 - i) * dayMs,
    open: 100,
    close: 100 + i,
    low: 90,
    high: 110 + i,
    volume: 10 + i,
  }))
  const pending = Promise.withResolvers()
  t.mock.method(globalThis, 'fetch', async (path) => {
    const params = new URL(path, 'http://localhost').searchParams
    const first = Number(params.get('oldest')),
      last = Number(params.get('latest'))
    if (first === 0) await pending.promise
    return Response.json(all.filter((b) => first <= b.time && b.time <= last))
  })
  const source = priceSource('848484', '일', true)
  source.load()
  await nextTurn()
  const { preview, data } = source.read()
  assert.equal(data, undefined)
  assert.equal(preview.get('일').length, 365)
  pending.resolve()
  await nextTurn()
  assert.equal(source.read().preview, undefined)
  const series = source.read().data
  const full = all.map((b) => ({ ...b, endTime: b.time }))
  for (const unit of ['일', '주', '월']) {
    const before = series.get(unit)
    const expected = unit === '일' ? full : aggregate(full, unit)
    assert.deepEqual(before, expected)
    assert.equal(seriesChecksum(before), seriesChecksum(expected))
  }
  assert.deepEqual(preview.get('일').slice(-145, -25), series.get('일').slice(-145, -25))
})
