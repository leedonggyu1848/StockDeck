import { test } from 'node:test'
import assert from 'node:assert/strict'
import { chartState, restoreChart } from '../src/chart/model.ts'
import { newDrawing } from '../src/chart/drawings/model.ts'
import { samsung } from '../src/market/catalog.ts'
import { clearDrawings, configureChart, openChart } from '../src/chat/chartActions.ts'
const signal = new AbortController().signal
const level = { kind: 'horizontal', start: { date: null, price: 70000 }, end: null, text: '지지선' }
const line = {
  kind: 'trend',
  start: { date: '2026-10-05', price: 68000 },
  end: { date: '2026-11-05', price: 70000 },
  text: '',
}
test('6개월 실거래 봉 범위, 지표 중복 방지, 비교 종목과 AI 도형을 함께 설정한다', async () => {
  const step = {
    ...openChart(samsung.code),
    months: 6,
    compare: ['000660'],
    studies: [
      { key: 'ma', periods: [20, 60] },
      { key: 'macd', periods: [] },
    ],
    drawings: [
      level,
      line,
      { ...line, kind: 'square' },
      { ...line, kind: 'fib' },
      { ...level, kind: 'note', text: '주석' },
    ],
  }
  const chart = await configureChart(step, undefined, signal)
  assert.equal(chart.count, 131)
  assert.deepEqual(
    chart.studies.map((s) => s.key),
    ['ma', 'vol', 'rsi', 'macd'],
  )
  assert.deepEqual(chart.compare.codes, ['000660'])
  assert.equal(chart.drawings.length, 5)
  assert.ok(chart.drawings.every((d) => d.origin === 'ai'))
  const next = await configureChart(step, chart, signal)
  assert.deepEqual(next.drawings, chart.drawings)
  assert.deepEqual(next.studies, chart.studies)
  assert.ok(restoreChart(JSON.parse(JSON.stringify(next)), samsung))
})
test('AI 도형 삭제는 직접 그린 도형과 잠근 도형을 유지한다', async () => {
  const chart = chartState(samsung)
  const user = newDrawing('horizontal', samsung.code, '일', '#123456', { time: 1, price: 1 })
  chart.drawings = [user]
  const step = { ...openChart(samsung.code), drawings: [level, line] }
  const next = await configureChart(step, chart, signal)
  next.drawings[1].locked = true
  assert.deepEqual(clearDrawings(next, samsung.code).drawings, [user, next.drawings[1]])
  assert.equal(chart.drawings.length, 1)
})
test('알 수 없는 종목·지표, 유효하지 않은 비교와 날짜에는 화면을 수정하지 않는다', async () => {
  const base = openChart(samsung.code)
  for (const wrong of [
    { code: 'NOT123' },
    { studies: [{ key: 'custom', periods: [] }] },
    { compare: ['005930'] },
    { drawings: [{ ...line, start: { date: '2026-10-04', price: 1 } }] },
    { studies: [{ key: 'macd', periods: [25, 20, 9] }] },
  ]) {
    await assert.rejects(configureChart({ ...base, ...wrong }, undefined, signal))
  }
})
