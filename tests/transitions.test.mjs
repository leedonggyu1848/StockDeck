import { resolvePriceBasis, toPricingParams, intervals, isIntraday } from '../src/market/series.ts'
import { priceOptionsFor } from '../src/chart/options.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { chartState } from '../src/chart/model.ts'
import { changeSeries, displayChange } from '../src/chart/transitions.ts'
import { samsung, findListing } from '../src/market/catalog.ts'

test('종목과 조회 구간을 변경하면 가격축과 위치만 초기화하고 사용자 설정을 유지한다', () => {
  const state = chartState(samsung)
  state.offset = 23
  state.display = {
    ...state.display,
    yZoom: 2,
    yShift: -1,
    padding: 0.3,
    adjusted: false,
    unified: true,
  }
  for (const change of [
    { stock: findListing('000660') },
    { interval: '주' },
    { count: 10 },
    { minutePeriod: { oldest: 0, latest: 86400000 } },
  ]) {
    const next = changeSeries(state, change)
    assert.deepEqual(next, {
      ...state,
      ...change,
      offset: 0,
      display: { ...state.display, yZoom: 1, yShift: 0 },
    })
    assert.equal(next.studies, state.studies)
    assert.equal(next.drawings, state.drawings)
    assert.equal(state.offset, 23)
    assert.equal(state.display.yZoom, 2)
  }
})

test('분봉에서 KRX 일봉으로 돌아가면 원주가를 명시하고 이전 분봉 범위와 여백은 유지한다', () => {
  const state = chartState(samsung)
  state.interval = '5분'
  state.minutePeriod = { oldest: 0, latest: 86400000 }
  state.offset = 20
  state.display = { ...state.display, adjusted: true, yZoom: 2, yShift: -1, padding: 0.2 }
  assert.deepEqual(changeSeries(state, { interval: '일', basis: 'krx-raw' }), {
    ...state,
    interval: '일',
    offset: 0,
    display: { ...state.display, adjusted: false, unified: false, yZoom: 1, yShift: 0 },
  })
})

test('시세 기준은 주기에 맞게 변환하고 명시적 KRX 선택을 보존한다', () => {
  for (const interval of intervals) {
    const options = priceOptionsFor(interval).map((option) => option.basis)
    assert.deepEqual(
      options,
      isIntraday(interval)
        ? ['toss-adjusted', 'toss-raw']
        : ['toss-adjusted', 'krx-raw', 'toss-raw'],
    )
    for (const basis of options) {
      const saved = JSON.parse(JSON.stringify(toPricingParams(basis)))
      assert.equal(resolvePriceBasis(interval, saved), basis)
    }
  }
  const krx = toPricingParams('krx-raw')
  assert.equal(krx.unified, false)
  assert.equal(resolvePriceBasis('5분', krx), 'toss-raw')
  assert.equal(resolvePriceBasis('주', krx), 'krx-raw')
})
test('실제 시세 기준 변경 시에만 위치와 가격축을 초기화한다', () => {
  const chart = chartState(samsung)
  chart.display = { ...chart.display, adjusted: true, unified: false, yZoom: 2 }
  const same = { ...chart.display, ...toPricingParams('toss-adjusted'), grid: false }
  assert.deepEqual(displayChange(chart, same), { display: same })
  const raw = { ...same, ...toPricingParams('krx-raw') }
  assert.deepEqual(displayChange(chart, raw), {
    offset: 0,
    display: { ...raw, yZoom: 1, yShift: 0 },
  })
})
