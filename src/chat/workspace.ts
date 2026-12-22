import { tools } from '../chart/drawings/model.ts'
import { findListing } from '../market/catalog.ts'
import {
  groups,
  insertTab,
  locate,
  tabIds,
  type Axis,
  type Layout,
  type TabId,
} from '../workspace/layout.ts'
import { linkedEdit } from '../workspace/links.ts'
import { newTab, reduceWorkspace, type Panel, type Workspace } from '../workspace/state.ts'
import { clearDrawings, configureChart, listed } from './chartActions.ts'
import { chartTabs } from './project.ts'
import type { ReportState } from './model.ts'
import type { Step } from './protocol.ts'

export function describe(step: Step) {
  if (step.type === 'report') return '이 답변을 보고서 창에서 열기'
  if (step.type === 'layout')
    return { arrange: '기본 배치', merge: '탭 모으기', dark: '다크 모드', light: '라이트 모드' }[
      step.mode
    ]
  const stock = findListing(step.code)?.name ?? step.code
  if (step.type === 'clearDrawings') return stock + ' · 잠금 해제된 AI 도형 삭제'
  if (step.type === 'company') return stock + ' · ' + step.section
  return [
    stock,
    step.target === 'new' ? '새 차트' : '차트 적용',
    step.interval && step.interval + '봉',
    step.months && step.months + '개월',
    step.bars && step.bars + '봉',
    ...step.compare,
    ...step.studies.map((s) => [s.key.toUpperCase(), ...s.periods].join(' ')),
    ...step.drawings.map((d) => tools[d.kind] + ' ' + d.start.price.toLocaleString('ko-KR')),
  ]
    .filter(Boolean)
    .join(' · ')
}

function split(axis: Axis, first: Layout, second: Layout, ratio = 0.5): Layout {
  return { kind: 'split', axis, ratio, first, second }
}
function tile(items: Layout[]): Layout {
  if (items.length === 1) return items[0]!
  const middle = Math.ceil(items.length / 2)
  return split(
    items.length > 2 ? 'column' : 'row',
    tile(items.slice(0, middle)),
    tile(items.slice(middle)),
    middle / items.length,
  )
}

// Keep every existing tab, including drafts and drawings. Only requested panels take focus.
function present(state: Workspace, source: TabId, targets: TabId[]): Workspace {
  const first = targets[0]
  if (!first || !state.layout) return state
  const current = first
  if (targets.length === 1) {
    const kind = state.panels[first]?.kind
    const shown = locate(state.layout, first)
    const anchor = groups(state.layout).find(
      (g) => !g.tabs.includes(source) && g.tabs.some((id) => state.panels[id]?.kind === kind),
    )
    const layout =
      shown && !shown.tabs.includes(source)
        ? reduceWorkspace(state, { type: 'select', id: first }).layout
        : anchor
          ? insertTab(state.layout, first, anchor.active, 'center')
          : insertTab(state.layout, first, source, kind === 'chart' ? 'left' : 'right')
    return { ...state, layout, current, maximized: false }
  }
  const active = [...targets, source]
  const tabs = new Map(active.map((id) => [id, [id]]))
  for (const id of tabIds(state.layout)) {
    if (tabs.has(id)) continue
    const match = active.find((k) => state.panels[k]?.kind === state.panels[id]?.kind)
    tabs.get(match ?? source)!.push(id)
  }
  const group = (id: TabId): Layout => ({ kind: 'group', tabs: tabs.get(id)!, active: id })
  const chartIds = targets.filter((id) => state.panels[id]?.kind === 'chart')
  const main = chartIds.length ? chartIds : targets
  const extra = targets.filter((id) => !main.includes(id))
  const left = tile(main.map(group))
  const layout = extra.length
    ? split('row', left, split('column', tile(extra.map(group)), group(source), 0.58), 0.66)
    : split('column', left, group(source), 0.68)
  return { ...state, current, maximized: false, layout }
}

// Build a candidate off-screen. Any unavailable stock, invalid study or failed lookup cancels the batch.
export async function plan(
  state: Workspace,
  source: TabId,
  steps: readonly Step[],
  report: ReportState,
  signal: AbortSignal,
) {
  const panel = state.panels[source]
  if (!panel || !locate(state.layout, source)) throw Error('요청한 창이 닫혔어요.')
  const preferred = panel.kind === 'chat' ? panel.origin : undefined
  let next = state
  const targets = new Set<TabId>()
  function add(panel: Panel) {
    const id = newTab()
    next = { ...next, panels: { ...next.panels, [id]: panel } }
    targets.add(id)
  }
  for (const step of steps) {
    signal.throwIfAborted()
    switch (step.type) {
      case 'chart': {
        const candidates = chartTabs(next, preferred).filter(
          (c) => c.chart.stock.code === step.code,
        )
        const existing =
          step.target === 'existing'
            ? (candidates.find((c) => c.chart.interval === step.interval) ?? candidates[0])
            : undefined
        const chart = await configureChart(step, existing?.chart, signal)
        if (existing) {
          next = linkedEdit(next, existing.id, chart)
          targets.add(existing.id)
        } else add(chart)
        break
      }
      case 'company':
        add({ kind: 'company', stock: listed(step.code), section: step.section })
        break
      case 'report':
        add(report)
        break
      case 'clearDrawings': {
        listed(step.code)
        for (const { id, chart } of chartTabs(next)) {
          const cleared = clearDrawings(chart, step.code)
          if (cleared !== chart) next = linkedEdit(next, id, cleared)
        }
        break
      }
      case 'layout':
        if (step.mode === 'dark' || step.mode === 'light') next = { ...next, theme: step.mode }
        else next = reduceWorkspace(next, { type: step.mode })
        break
    }
  }
  signal.throwIfAborted()
  return present(next, source, [...targets])
}

// Rebase unrelated edits (e.g. a new chat delta) without reverting them when undoing the layout.
export function patch(current: Workspace, from: Workspace, to: Workspace): Workspace | null {
  if (
    current.layout !== from.layout ||
    current.links !== from.links ||
    current.theme !== from.theme
  )
    return null
  const panels = { ...current.panels }
  for (const id of new Set([...tabIds(from.layout), ...tabIds(to.layout)])) {
    if (from.panels[id] === to.panels[id]) continue
    if (current.panels[id] !== from.panels[id]) return null
    if (to.panels[id]) panels[id] = to.panels[id]
    else delete panels[id]
  }
  return { ...to, panels }
}
