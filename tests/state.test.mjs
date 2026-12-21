import assert from 'node:assert/strict'
import test from 'node:test'
import { initialWorkspace, reduceWorkspace, createPanel } from '../src/workspace/state.ts'
import { serialize, deserialize } from '../src/workspace/storage.ts'
import { tabIds } from '../src/workspace/layout.ts'
import { listings } from '../src/market/catalog.ts'

test('복제한 차트의 종목과 지표가 원본에 영향을 주지 않는다', () => {
  const initial = initialWorkspace()
  const source = initial.panels['tab-chart']
  const added = reduceWorkspace(initial, {
    type: 'open',
    anchor: 'tab-chart',
    id: 'tab-new',
    where: 'center',
    panel: source,
  })
  const edited = reduceWorkspace(added, {
    type: 'edit',
    id: 'tab-new',
    panel: { ...source, stock: listings[1], studies: [] },
  })
  assert.equal(edited.panels['tab-chart'], source)
  assert.notEqual(edited.panels['tab-new'].stock, source.stock)
  assert.deepEqual(deserialize(serialize(edited)), edited)
  const restored = reduceWorkspace(edited, { type: 'arrange' })
  assert.deepEqual(restored.panels, edited.panels)
  assert.deepEqual(tabIds(restored.layout), ['tab-chart', 'tab-new', 'tab-company', 'tab-chat'])
})

test('모든 창을 닫아도 다시 열고 복구할 수 있다', () => {
  let state = initialWorkspace()
  for (const id of tabIds(state.layout)) {
    state = reduceWorkspace(state, { type: 'close', id })
    assert.deepEqual(deserialize(serialize(state)), state)
  }
  assert.equal(state.current, null)
  state = reduceWorkspace(state, {
    type: 'open',
    id: 'tab-q',
    anchor: null,
    panel: createPanel('chat'),
    where: 'center',
  })
  assert.deepEqual(deserialize(serialize(state)), state)
})

test('비정상 저장 데이터는 거부한다', () => {
  const snapshot = serialize(initialWorkspace())
  for (const raw of [
    '{',
    '{}',
    snapshot.replace('"005930"', '"000000"'),
    snapshot.replace('"count":110', '"count":"110"'),
    snapshot.replace('"rsi"', '"bad"'),
    snapshot.replace('"questions":[', '"questions":[{},'),
  ])
    assert.equal(deserialize(raw), null)
})
