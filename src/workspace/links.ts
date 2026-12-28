import { linkColors } from '../ui/tokens/marks.ts'
import type { ChartState } from '../chart/model.ts'
import { atDate, indexForTime, viewport } from '../chart/geometry.ts'
import { changeSeries } from '../chart/transitions.ts'
import { marketBars } from '../market/history.ts'
import { isRecord, oneOf } from '../validation.ts'
import { isTabId, tabIds, type TabId } from './layout.ts'
import type { Panel, Workspace } from './state.ts'

export const colors = ['빨강', '파랑', '초록', '노랑', '보라'] as const
export type Color = (typeof colors)[number]
export const colorHex: Record<Color, string> = linkColors
export const properties = ['종목', '봉 주기', '십자선', '날짜', '지표', '도형', '확대'] as const
export type Property = (typeof properties)[number]
export type Links = {
  members: Partial<Record<TabId, Color>>
  groups: Partial<Record<Color, readonly Property[]>>
}
export const defaults: readonly Property[] = ['종목', '날짜', '십자선']
export const unlinked: Links = { members: {}, groups: {} }
export type LinkAction =
  { type: 'join'; id: TabId; color: Color | null } | { type: 'sync'; id: TabId; item: Property }
export function readLinks(value: unknown, panels: Workspace['panels']): Links | null {
  if (value === undefined) return unlinked
  if (!isRecord(value) || !isRecord(value.members) || !isRecord(value.groups)) return null
  const links: Links = { members: {}, groups: {} }
  for (const [color, items] of Object.entries(value.groups)) {
    if (!oneOf(color, colors) || !Array.isArray(items) || !items.every((x) => oneOf(x, properties)))
      return null
    links.groups[color] = items
  }
  for (const rawId of Object.keys(panels)) {
    if (!isTabId(rawId)) continue
    const id = rawId
    const color = value.members[id]
    if (color === undefined) continue
    if (!oneOf(color, colors) || panels[id]?.kind === 'chat' || panels[id]?.kind === 'report')
      return null
    links.members[id] = color
  }
  return links
}
function sharedIds(state: Workspace, color: Color) {
  return tabIds(state.layout).filter((id) => state.links.members[id] === color)
}
export function stockPeers(state: Workspace, id: TabId) {
  const color = state.links.members[id]
  if (!color || !(state.links.groups[color] ?? defaults).includes('종목')) return []
  return sharedIds(state, color).filter((tab) => tab !== id)
}
function rightEdge(panel: ChartState) {
  const bars = marketBars(panel.stock, panel.interval, panel.display, panel.minutePeriod)
  return bars[bars.length - viewport(panel, bars.length).offset - 1]?.time
}

function synchronize(
  target: Panel,
  source: Panel,
  previous: Panel | undefined,
  fields: readonly Property[],
): Panel {
  if (
    target.kind === 'chat' ||
    target.kind === 'report' ||
    source.kind === 'chat' ||
    source.kind === 'report'
  )
    return target
  const changed =
    fields.includes('종목') &&
    source.stock.code !== previous?.stock.code &&
    target.stock !== source.stock
  const stock = changed ? source.stock : target.stock
  if (target.kind === 'company' || target.kind === 'market')
    return changed ? { ...target, stock } : target
  let next = changed ? changeSeries(target, { stock }) : target
  if (source.kind !== 'chart') return next
  const prev = previous?.kind === 'chart' ? previous : undefined
  if (
    fields.includes('봉 주기') &&
    source.interval !== prev?.interval &&
    next.interval !== source.interval
  ) {
    next = changeSeries(next, { interval: source.interval })
  }
  if (fields.includes('지표') && source.studies !== prev?.studies)
    next = { ...next, studies: source.studies }
  if (fields.includes('도형') && source.drawings !== prev?.drawings)
    next = { ...next, drawings: source.drawings }
  const before = prev?.display,
    after = source.display
  const zoom =
    fields.includes('확대') && (source.count !== prev?.count || after.yZoom !== before?.yZoom)
  if (zoom) {
    next = {
      ...next,
      count: source.count,
      display: { ...next.display, yZoom: after.yZoom },
    }
  }
  if (
    fields.includes('날짜') &&
    (!prev ||
      source.offset !== prev.offset ||
      source.interval !== prev.interval ||
      source.stock !== prev.stock ||
      zoom)
  ) {
    const anchor = rightEdge(source)
    if (anchor !== undefined) {
      const bars = marketBars(next.stock, next.interval, next.display, next.minutePeriod)
      if (!bars.length) return next
      const index = indexForTime(bars, anchor, next.interval)
      next = {
        ...next,
        ...atDate(bars, next.count, index === null ? anchor : (bars[index]?.time ?? anchor), 1),
      }
    }
  }
  return next
}

export function linkedEdit(state: Workspace, id: TabId, panel: Panel): Workspace {
  const previous = state.panels[id]
  const panels: Workspace['panels'] = { ...state.panels, [id]: panel }
  const color = state.links.members[id]
  if (color) {
    const fields = state.links.groups[color] ?? defaults
    for (const peer of sharedIds(state, color)) {
      const target = panels[peer]
      if (target && peer !== id) panels[peer] = synchronize(target, panel, previous, fields)
    }
  }
  return { ...state, panels }
}

// 연결을 켜는 순간 기존 도형을 병합해 다른 차트의 작업을 잃지 않는다.
function mergeDrawings(panels: Workspace['panels'], ids: TabId[]) {
  const combined = new Map<string, ChartState['drawings'][number]>()
  for (const id of ids) {
    const panel = panels[id]
    if (panel?.kind === 'chart') for (const d of panel.drawings) combined.set(d.id, d)
  }
  const drawings = [...combined.values()]
  for (const id of ids) {
    const panel = panels[id]
    if (panel?.kind === 'chart') panels[id] = { ...panel, drawings }
  }
}
export function linkChange(state: Workspace, action: LinkAction): Workspace {
  const { id } = action
  const active = state.panels[id]
  if (!active || active.kind === 'chat' || active.kind === 'report') return state
  const panels = { ...state.panels },
    members = { ...state.links.members },
    groups = { ...state.links.groups }
  const next = { ...state, panels, links: { members, groups } }
  if (action.type === 'join') {
    if (!action.color) {
      delete members[id]
      return next
    }
    const color = action.color
    if (members[id] === color) return state
    const fields = groups[color] ?? defaults
    members[id] = color
    const ids = sharedIds(next, color)
    const others = ids.filter((tab) => tab !== id).map((tab) => panels[tab])
    const source = others.find((panel) => panel?.kind === 'chart') ?? others[0]
    if (fields.includes('도형')) mergeDrawings(panels, ids)
    if (source)
      panels[id] = synchronize(
        panels[id] ?? active,
        source,
        undefined,
        fields.filter((v) => v !== '도형'),
      )
    return next
  }
  const color = members[id]
  if (!color) return state
  const fields = groups[color] ?? defaults
  const { item } = action
  if (fields.includes(item)) {
    groups[color] = fields.filter((v) => v !== item)
    return next
  }
  groups[color] = [...fields, item]
  const ids = sharedIds(next, color)
  if (item === '도형') mergeDrawings(panels, ids)
  else
    for (const peer of ids) {
      const panel = panels[peer]
      if (panel && id !== peer) panels[peer] = synchronize(panel, active, undefined, [item])
    }
  return next
}
