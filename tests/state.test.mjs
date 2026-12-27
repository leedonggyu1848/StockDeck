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
  })
  assert.deepEqual(deserialize(serialize(state)), state)
})

test('전체 구간이나 긴 과거 이력을 보고 저장한 차트의 봉 수와 위치를 복원한다', () => {
  const state = initialWorkspace()
  const id = 'tab-chart'
  for (const view of [
    { count: 2600, offset: 0 },
    { count: 15000, offset: 11000 },
  ]) {
    const edited = reduceWorkspace(state, {
      type: 'edit',
      id,
      panel: { ...state.panels[id], ...view },
    })
    assert.deepEqual(deserialize(serialize(edited)), edited)
  }
})

test('저장된 오른쪽 여백은 설정값에 관계없이 제거한다', () => {
  const state = initialWorkspace()
  const original = state.panels['tab-chart']
  const restore = (padding) => {
    state.panels['tab-chart'] = { ...original, display: { ...original.display, padding } }
    return deserialize(serialize(state)).panels['tab-chart']
  }
  assert.deepEqual(restore(0.5979166666666667), original)
  for (const padding of [0, 0.035, 0.125, 0.355, 0.6]) {
    assert.deepEqual(restore(padding), original)
  }
})

test('비정상 저장 데이터는 거부한다', () => {
  const snapshot = serialize(initialWorkspace())
  for (const raw of [
    '{',
    '{}',
    snapshot.replace('"005930"', '"000000"'),
    snapshot.replace('"count":120', '"count":"110"'),
    snapshot.replace('"count":120', '"count":9007199254740992'),
    snapshot.replace('"offset":0', '"offset":-1'),
    snapshot.replace('"rsi"', '"bad"'),
    snapshot.replace('"questions":[', '"questions":[{},'),
  ])
    assert.equal(deserialize(raw), null)
})

test('연결 색과 항목마다 종목·주기·이동·지표·도형을 독립적으로 전달한다', async () => {
  const { newDrawing } = await import('../src/chart/drawings/model.ts')
  let state = initialWorkspace()
  const id = 'tab-chart',
    peer = 'tab-new',
    company = 'tab-company'
  const send = (action) => {
    state = reduceWorkspace(state, action)
  }
  const edit = (target, patch) =>
    send({ type: 'edit', id: target, panel: { ...state.panels[target], ...patch } })
  const join = (id, color) => send({ type: 'join', id, color })
  const sync = (item) => send({ type: 'sync', id, item })
  send({
    type: 'open',
    anchor: id,
    id: peer,
    panel: createPanel('chart', listings[1]),
  })
  send({ type: 'move', id: peer, anchor: id, where: 'bottom' })
  join(id, '파랑')
  join(peer, '파랑')
  join(company, '빨강')
  assert.equal(state.panels[peer].stock, listings[0])
  edit(peer, { stock: listings[2], count: 70, offset: 150 })
  assert.equal(state.panels[id].stock, listings[2])
  assert.equal(state.panels[company].stock, listings[0])
  assert.equal(state.panels[id].offset, 150)
  assert.equal(state.panels[id].count, 120)
  join(company, '파랑')
  assert.equal(state.panels[company].stock, listings[2])
  edit(company, { stock: listings[3] })
  assert.equal(state.panels[peer].stock, listings[3])
  sync('종목')
  sync('확대')
  sync('봉 주기')
  sync('지표')
  edit(id, { interval: '주', stock: listings[1], studies: [], count: 45 })
  assert.equal(state.panels[peer].stock, listings[3])
  assert.equal(state.panels[peer].interval, '주')
  assert.equal(state.panels[peer].count, 45)
  assert.equal(state.panels[peer].studies.length, 0)
  const make = () => newDrawing('trend', '005930', '일', '#123abc', { time: 123, price: 100 })
  edit(id, { drawings: [make()] })
  edit(peer, { drawings: [make()] })
  sync('도형')
  assert.equal(state.panels[peer].drawings.length, 2)
  edit(peer, { drawings: [] })
  assert.equal(state.panels[id].drawings.length, 0)
  assert.deepEqual(state, deserialize(serialize(state)))
  join(id, null)
  edit(id, { interval: '월' })
  assert.equal(state.panels[peer].interval, '주')
  send({ type: 'close', id: peer })
  assert.equal(state.links.members[peer], undefined)
})

test('작업공간 기본 프리셋 네 종류는 저장과 복원 후 그룹·패널 정보가 유지된다', async () => {
  const { workspacePresets } = await import('../src/workspace/presets.ts')
  const presets = workspacePresets(listings[4], 'light')
  assert.equal(presets.length, 4)
  for (const { state } of presets) {
    assert.equal(state.theme, 'light')
    assert.deepEqual(deserialize(serialize(state)), state)
    assert.equal(tabIds(state.layout).length, Object.keys(state.panels).length)
  }
})

test('부분 복구는 유효 탭과 초안, 테마, 배치를 보존하고 선택한 탭만 복원하거나 닫는다', async () => {
  const { planRecovery } = await import('../src/workspace/recovery.ts')
  const state = initialWorkspace()
  state.theme = 'light'
  state.panels['tab-chat'].draft = '비공개 초안'
  state.current = 'tab-company'
  state.links = {
    members: { 'tab-chart': '빨강', 'tab-company': '빨강' },
    groups: { 빨강: ['종목'] },
  }
  const raw = JSON.parse(serialize(state))
  raw.panels['tab-company'].stock = '999999'
  const text = JSON.stringify(raw)
  assert.equal(deserialize(text), null)
  const { invalid, recover } = planRecovery(text)
  assert.equal(invalid.length, 1)
  const [issue] = invalid
  const replaced = recover({ [issue.id]: issue.replace(listings[1]) })
  assert.equal(replaced.panels['tab-company'].stock, listings[1])
  assert.deepEqual(replaced.layout, state.layout)
  assert.deepEqual(replaced.links, state.links)
  assert.equal(replaced.current, state.current)
  for (const saved of [
    replaced,
    recover({}),
    planRecovery(JSON.stringify({ ...raw, layout: {} })).recover({}),
  ]) {
    assert.equal(saved.theme, 'light')
    assert.equal(saved.panels['tab-chat'].draft, '비공개 초안')
    assert.deepEqual(deserialize(serialize(saved)), saved)
  }
  assert.deepEqual(tabIds(recover({}).layout), ['tab-chart', 'tab-chat'])
  assert.deepEqual(planRecovery('broken').recover({}), initialWorkspace())
})

test('같은 주기에서는 거래소와 주가 기준을 밝히고 중복된 탭에만 번호를 붙인다', async () => {
  const { tabTitles } = await import('../src/workspace/tabTitles.ts')
  const chart = initialWorkspace().panels['tab-chart']
  const variant = (adjusted, unified) => ({
    ...chart,
    stock: { ...chart.stock, quote: {} },
    display: { ...chart.display, adjusted, unified },
  })
  const panels = {
    'tab-a': variant(false, false),
    'tab-b': variant(false, true),
    'tab-c': variant(true, false),
    'tab-d': variant(true, false),
  }
  const titles = tabTitles(Object.keys(panels), panels)
  assert.deepEqual(
    [...titles.values()].map((entry) => entry.title),
    [
      '삼성전자 · 일봉 · KRX 원주가',
      '삼성전자 · 일봉 · 토스 통합 원주가',
      '삼성전자 · 일봉 · 토스 통합 수정주가 1',
      '삼성전자 · 일봉 · 토스 통합 수정주가 2',
    ],
  )
  assert.equal(tabTitles(['tab-b'], panels).get('tab-b').title, '삼성전자 · 일봉')
})

test('종목 목록의 선택만 연결하고 검색·페이지는 탭별로 복원한다', () => {
  let state = initialWorkspace()
  const dispatch = (change) => {
    state = reduceWorkspace(state, change)
  }
  const id = 'tab-market'
  dispatch({ type: 'open', anchor: 'tab-company', id, panel: createPanel('market') })
  for (const tab of ['tab-chart', 'tab-company', id])
    dispatch({ type: 'join', id: tab, color: '파랑' })
  const chart = state.panels['tab-chart']
  const list = state.panels[id]
  const options = {
    ...list.options,
    table: '기간 비교',
    sort: '5일 등락률',
    query: 'ㅅ',
    onlyStars: true,
  }
  dispatch({ type: 'edit', id, panel: { ...list, page: 2, options } })
  assert.equal(state.panels['tab-chart'], chart)
  dispatch({ type: 'edit', id, panel: { ...state.panels[id], stock: listings[1] } })
  assert.equal(state.panels['tab-chart'].stock, listings[1])
  assert.equal(state.panels['tab-company'].stock, listings[1])
  dispatch({
    type: 'edit',
    id: 'tab-chart',
    panel: { ...chart, stock: listings[2], interval: '주' },
  })
  assert.deepEqual(state.panels[id], { ...list, stock: listings[2], options, page: 2 })
  dispatch({ type: 'arrange' })
  assert.deepEqual(tabIds(state.layout), ['tab-chart', 'tab-company', id, 'tab-chat'])
  assert.deepEqual(deserialize(serialize(state)), state)
  dispatch({ type: 'close', id })
  assert.equal(state.links.members[id], undefined)
  assert.equal(tabIds(state.layout).includes(id), false)
})

test('시장 탐색 배치는 종목만 공유하며 저장 후에도 KRX 일봉을 사용한다', async () => {
  const { stockBrowser } = await import('../src/workspace/presets.ts')
  const workspace = stockBrowser(listings[2], 'light')
  const restored = deserialize(serialize(workspace))
  assert.deepEqual(restored, workspace)
  assert.deepEqual(tabIds(restored.layout), ['tab-market', 'tab-chart', 'tab-company'])
  assert.deepEqual(restored.links.groups.파랑, ['종목'])
  assert.deepEqual(Object.values(restored.links.members), ['파랑', '파랑', '파랑'])
  assert.ok(Object.values(restored.panels).every((panel) => panel.stock === listings[2]))
  const chart = restored.panels['tab-chart']
  assert.equal(chart.display.keepKrx, true)
  assert.equal(chart.display.adjusted, false)
  assert.equal(chart.display.unified, false)
})

test('시장 필터에서 목록을 열어도 기존 탭·시세 기준·연결 설정은 유지한다', () => {
  const initial = initialWorkspace()
  const id = 'tab-list'
  const panel = createPanel('market', listings[3])
  const open = { type: 'dockList', id, panel }
  const first = reduceWorkspace(initial, open)
  assert.equal(first.current, id)
  assert.equal(first.layout.second, initial.layout)
  assert.equal(first.panels[id].stock, initial.panels['tab-chart'].stock)
  assert.equal(first.panels['tab-chart'], initial.panels['tab-chart'])
  assert.equal(first.links.members[id], first.links.members['tab-chart'])
  assert.deepEqual(first.links.groups[first.links.members[id]], ['종목'])
  const another = reduceWorkspace(first, { ...open, id: 'tab-another' })
  assert.equal(another.layout.first.kind, 'group')
  assert.deepEqual(another.layout.first.tabs, [id, 'tab-another'])
  assert.equal(another.panels[id], first.panels[id])
  assert.equal(another.links.members['tab-another'], first.links.members[id])
  assert.deepEqual(deserialize(serialize(another)), another)

  const custom = {
    ...initial,
    links: { members: { 'tab-chart': '초록' }, groups: { 초록: ['도형'] } },
  }
  const detached = reduceWorkspace(custom, open)
  assert.equal(detached.links, custom.links)
  assert.equal(detached.panels[id].stock, panel.stock)
  const empty = reduceWorkspace({ ...initial, current: null, panels: {}, layout: null }, open)
  assert.deepEqual(tabIds(empty.layout), [id])
  assert.deepEqual(deserialize(serialize(empty)), empty)
})
