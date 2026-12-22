import test from 'node:test'
import assert from 'node:assert/strict'
import {
  activate,
  defaultLayout,
  group,
  groups,
  insertTab,
  locate,
  readLayout,
  removeTab,
  resize,
  tabIds,
} from '../src/workspace/layout.ts'
const initial = defaultLayout(group('tab-a'), group('tab-b'), group('tab-c'))

test('그룹 간 이동 후 빈 그룹을 합치고 탭 재정렬과 선택을 보존한다', () => {
  let tree = insertTab(initial, 'tab-c', 'tab-b', 'before')
  assert.deepEqual(tabIds(tree), ['tab-a', 'tab-c', 'tab-b'])
  assert.equal(groups(tree).length, 2)
  tree = insertTab(tree, 'tab-c', 'tab-b', 'after')
  assert.deepEqual(tabIds(tree), ['tab-a', 'tab-b', 'tab-c'])
  assert.equal(locate(tree, 'tab-b').active, 'tab-c')
  tree = activate(tree, 'tab-b')
  assert.equal(locate(tree, 'tab-b').active, 'tab-b')
  tree = removeTab(tree, 'tab-b')
  assert.equal(locate(tree, 'tab-c').active, 'tab-c')
  assert.deepEqual(removeTab(removeTab(tree, 'tab-c'), 'tab-a'), null)
  assert.deepEqual(tabIds(initial), ['tab-a', 'tab-b', 'tab-c'])
})

test('창 분할과 잘못된 저장 상태 검사', () => {
  const tree = insertTab(initial, 'tab-d', 'tab-b', 'bottom')
  assert.equal(tree.second.first.axis, 'column')
  assert.deepEqual(tabIds(tree), ['tab-a', 'tab-b', 'tab-d', 'tab-c'])
  assert.equal(resize(tree, '10', 0.92).second.first.ratio, 0.92)
  assert.equal(resize(tree, '', 2).ratio, 0.95)
  assert.deepEqual(readLayout(JSON.parse(JSON.stringify(tree))), tree)
  for (const bad of [
    { ...initial, ratio: 0 },
    { ...initial, first: group('tab-b') },
    { ...group('tab-x'), active: 'tab-y' },
    { ...initial, axis: 'bogus' },
  ])
    assert.equal(readLayout(bad), null)
})

test('연속 배치 변경에서 탭 손실과 중복이 없다', () => {
  const ids = Array.from({ length: 12 }, (_, i) => 'tab-' + i)
  let tree = null
  for (const id of ids) tree = insertTab(tree, id, null, 'center')
  let seed = 345
  const pick = (arr) => {
    seed = (seed * 16807) % 2147483647
    return arr[seed % arr.length]
  }
  for (let i = 0; i < 600; i++) {
    tree = insertTab(
      tree,
      pick(ids),
      pick(ids),
      pick(['left', 'right', 'top', 'bottom', 'center', 'before', 'after']),
    )
    assert.deepEqual(tabIds(tree).sort(), [...ids].sort())
    assert.deepEqual(readLayout(tree), tree)
  }
})
