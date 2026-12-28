import { restoreStockList } from '../market/stockList.ts'
import { localKey } from '../market/mode.ts'
import { readLinks, unlinked } from './links.ts'
import { restoreChart } from '../chart/model.ts'
import { restoreChat, restoreReport } from '../chat/model.ts'
import { sections } from '../company/model.ts'
import { findListing } from '../market/catalog.ts'
import { isRecord, oneOf } from '../validation.ts'
import { isTabId, locate, readLayout, tabIds } from './layout.ts'
import { initialWorkspace, type Panel, type Workspace } from './state.ts'

export const storageKey = localKey('workspace.v1')

export function restorePanel(value: unknown): Panel | null {
  if (!isRecord(value)) return null
  const stock = findListing(value.stock)
  if (!stock) return null
  switch (value.kind) {
    case 'chart':
      return restoreChart(value, stock)
    case 'report':
      return restoreReport(value, stock)
    case 'chat':
      return restoreChat(value, stock)
    case 'market':
      return restoreStockList(value, stock)
    case 'company':
      return oneOf(value.section, sections)
        ? { kind: 'company', stock, section: value.section }
        : null
    default:
      return null
  }
}

// Panels are immutable. Serializing one edited tab can reuse the others verbatim.
const encoded = new WeakMap<Panel, string>()
export function serialize(state: Workspace) {
  const { panels, ...layout } = state
  const entries = Object.entries(panels).flatMap(([id, panel]) => {
    if (!panel) return []
    let text = encoded.get(panel)
    if (!text) {
      text = JSON.stringify(panel, (key, value: unknown) =>
        key === 'stock' && isRecord(value) ? value.code : value,
      )
      encoded.set(panel, text)
    }
    return JSON.stringify(id) + ':' + text
  })
  return JSON.stringify(layout).slice(0, -1) + ',"panels":{' + entries.join(',') + '}}'
}

export function deserialize(source: string): Workspace | null {
  let data: unknown
  try {
    data = JSON.parse(source)
  } catch {
    return null
  }
  if (
    !isRecord(data) ||
    !isRecord(data.panels) ||
    !oneOf(data.theme, ['dark', 'light'] as const) ||
    typeof data.maximized !== 'boolean'
  )
    return null
  const layout = readLayout(data.layout)
  if (!layout) {
    if (data.layout !== null || data.current !== null) return null
    return {
      links: unlinked,
      layout: null,
      current: null,
      maximized: false,
      panels: {},
      theme: data.theme,
    }
  }
  if (!isTabId(data.current) || locate(layout, data.current)?.active !== data.current) return null
  const panels: Workspace['panels'] = {}
  for (const id of tabIds(layout)) {
    const panel = restorePanel(data.panels[id])
    if (!panel) return null
    panels[id] = panel
  }
  const links = readLinks(data.links, panels)
  if (!links) return null
  return {
    links,
    layout,
    current: data.current,
    theme: data.theme,
    maximized: data.maximized,
    panels,
  }
}

export type Startup = { state: Workspace; blocked: boolean; damaged?: string }

export function loadWorkspace(): Startup {
  let raw: string | null
  try {
    raw = localStorage.getItem(storageKey)
  } catch {
    return { state: initialWorkspace(), blocked: true }
  }
  if (raw === null) return { state: initialWorkspace(), blocked: false }
  const state = deserialize(raw)
  return state
    ? { state, blocked: false }
    : { state: initialWorkspace(), damaged: raw, blocked: true }
}
