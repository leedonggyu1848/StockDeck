import test from 'node:test'
import assert from 'node:assert/strict'
import { chartState } from '../src/chart/model.ts'
import { changeSeries } from '../src/chart/transitions.ts'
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
