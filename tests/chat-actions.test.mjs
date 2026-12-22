import { test } from 'node:test'
import assert from 'node:assert/strict'
import { chartState, restoreChart } from '../src/chart/model.ts'
import { newDrawing } from '../src/chart/drawings/model.ts'
import { samsung } from '../src/market/catalog.ts'
import { clearDrawings, configureChart, openChart } from '../src/chat/chartActions.ts'
import { plan } from '../src/chat/workspace.ts'
import {
  initialWorkspace,
  reduceWorkspace,
  patchWorkspace as patch,
} from '../src/workspace/state.ts'
import { deserialize, serialize } from '../src/workspace/storage.ts'
import { groups, tabIds } from '../src/workspace/layout.ts'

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

const report = {
  kind: 'report',
  stock: samsung,
  title: '비교',
  sources: [],
  answer: { markdown: '결과', blocks: [] },
}
test('두 차트와 보고서를 동시에 배치하고 답변, 초안과 기존 탭을 보존해 되돌린다', async () => {
  const state = initialWorkspace()
  const result = await plan(
    state,
    'tab-chat',
    [
      { ...openChart('005930'), target: 'existing', drawings: [level] },
      openChart('000660'),
      { type: 'report' },
    ],
    report,
    signal,
  )
  assert.equal(result.layout.axis, 'row')
  assert.deepEqual(
    groups(result.layout).map((g) => result.panels[g.active].kind),
    ['chart', 'chart', 'report', 'chat'],
  )
  assert.equal(tabIds(result.layout).length, 5)
  assert.equal(result.panels['tab-chart'].drawings.length, 1)
  assert.equal(state.panels['tab-chart'].drawings.length, 0)
  const restored = deserialize(serialize(result))
  const arranged = reduceWorkspace(restored, { type: 'arrange' })
  assert.equal(tabIds(arranged.layout).length, 5)
  assert.deepEqual(
    Object.values(arranged.panels).find((p) => p.kind === 'report'),
    report,
  )
  const changed = reduceWorkspace(result, {
    type: 'edit',
    id: 'tab-chat',
    panel: { ...result.panels['tab-chat'], draft: '작성 중' },
  })
  const undo = patch(changed, result, state)
  assert.equal(undo.panels['tab-chat'].draft, '작성 중')
  assert.deepEqual(undo.layout, state.layout)
  assert.equal(undo.panels['tab-chart'].drawings.length, 0)
  assert.equal(
    patch(reduceWorkspace(result, { type: 'close', id: 'tab-chart' }), result, state),
    null,
  )
})
test('잘못된 복합 동작은 일부만 적용하지 않고 기존 연결·탭을 모두 보존한다', async () => {
  const state = initialWorkspace()
  const original = serialize(state)
  await assert.rejects(
    plan(
      state,
      'tab-chat',
      [{ ...openChart('005930'), target: 'existing', drawings: [level] }, openChart('123XYZ')],
      report,
      signal,
    ),
  )
  assert.equal(serialize(state), original)
  const company = await plan(
    state,
    'tab-chat',
    [{ type: 'company', code: '000660', section: '재무' }],
    report,
    signal,
  )
  assert.equal(company.panels[company.current].section, '재무')
  assert.ok(deserialize(serialize(company)))
})
test('같은 요청에서 방금 연 차트에 이어서 적용하고 마지막 탭 배치를 지킨다', async () => {
  const state = initialWorkspace()
  const original = state.panels['tab-chart']
  original.interval = '주'
  original.display = { ...original.display, adjusted: false, type: '하이킨 아시' }
  const edit = {
    ...openChart('005930'),
    target: 'existing',
    studies: [{ key: 'macd', periods: [] }],
  }
  const result = await plan(
    state,
    'tab-chat',
    [
      { ...openChart('005930'), drawings: [level] },
      edit,
      { type: 'clearDrawings', code: '005930' },
      { type: 'layout', mode: 'merge' },
    ],
    report,
    signal,
  )
  assert.equal(groups(result.layout).length, 1)
  assert.equal(tabIds(result.layout).length, 4)
  assert.equal(result.panels['tab-chart'], original)
  const chart = result.panels[result.current]
  assert.notEqual(chart, original)
  assert.equal(chart.interval, '주')
  assert.equal(chart.display.adjusted, false)
  assert.equal(chart.display.type, '하이킨 아시')
  assert.equal(chart.studies.at(-1).key, 'macd')
  assert.equal(chart.drawings.length, 0)
  assert.ok(deserialize(serialize(result)))
  await assert.rejects(configureChart({ ...edit, bars: 20, months: 1 }, original, signal), /기간/)
})
