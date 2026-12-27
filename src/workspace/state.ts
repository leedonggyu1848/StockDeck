import { dockList } from './dockList.ts'
import { unlinked, linkedEdit, linkChange, type Links, type LinkAction } from './links.ts'
import { type ChartState, chartState } from '../chart/model.ts'
import { newStockList, type StockListState } from '../market/stockList.ts'
import type { CompanyState } from '../company/model.ts'
import { applyReply, type ReplyUpdate, type ReportState, type ChatState } from '../chat/model.ts'
import { samsung, type Listing } from '../market/catalog.ts'
import {
  activate,
  defaultLayout,
  group,
  groups,
  insertTab,
  locate,
  removeTab,
  resize,
  tabIds,
  type Group,
  type Destination,
  type Layout,
  type TabId,
} from './layout.ts'

export type Panel = ChartState | CompanyState | ChatState | ReportState | StockListState
export type Kind = Panel['kind']
export const labels = {
  chart: '차트',
  market: '종목 목록',
  company: '회사정보',
  chat: 'AI 채팅',
  report: 'AI 보고서',
} satisfies Record<Kind, string>
export type Theme = 'dark' | 'light'
export type Workspace = {
  links: Links
  layout: Layout | null
  panels: Partial<Record<TabId, Panel>>
  current: TabId | null
  maximized: boolean
  theme: Theme
}

export function createPanel(kind: Exclude<Kind, 'report'>, stock: Listing = samsung): Panel {
  switch (kind) {
    case 'chart':
      return chartState(stock)
    case 'market':
      return newStockList(stock)
    case 'company':
      return { kind, stock, section: '개요' }
    case 'chat':
      return { kind, stock, draft: '', questions: [] }
  }
}

export function initialWorkspace(): Workspace {
  return {
    links: unlinked,
    layout: defaultLayout(group('tab-chart'), group('tab-company'), group('tab-chat')),
    current: 'tab-chart',
    maximized: false,
    theme: 'dark',
    panels: {
      'tab-chart': createPanel('chart'),
      'tab-company': createPanel('company'),
      'tab-chat': createPanel('chat'),
    },
  }
}

export type Action =
  | LinkAction
  | ReplyUpdate
  | { type: 'patch'; from: Workspace; to: Workspace }
  | { type: 'restore'; state: Workspace }
  | { type: 'select' | 'close' | 'maximize'; id: TabId }
  | { type: 'edit'; id: TabId; panel: Panel }
  | { type: 'dockList'; id: TabId; panel: StockListState }
  | { type: 'open'; id: TabId; anchor: TabId | null; panel: Panel }
  | { type: 'move'; id: TabId; anchor: TabId; where: Destination }
  | { type: 'resize'; path: string; ratio: number }
  | { type: 'theme' | 'merge' | 'arrange' }

export function newTab(): TabId {
  return `tab-${crypto.randomUUID()}`
}

function arrange(state: Workspace): Workspace {
  const panels = { ...state.panels }
  const ids = tabIds(state.layout)
  const byKind = (kind: Kind) => ids.filter((id) => panels[id]?.kind === kind)
  function forKind(kind: Exclude<Kind, 'report'>): Group {
    const related = byKind(kind)
    if (kind === 'chat') related.push(...byKind('report'))
    if (kind === 'company') related.push(...byKind('market'))
    const id: TabId = `tab-${kind}`
    if (!related.length) {
      panels[id] = createPanel(kind)
      return group(id)
    }
    return {
      kind: 'group',
      tabs: related,
      active: related.find((t) => t === state.current) ?? related[0] ?? id,
    }
  }
  const chart = forKind('chart'),
    company = forKind('company'),
    chat = forKind('chat')
  return {
    ...state,
    layout: defaultLayout(chart, company, chat),
    panels,
    current: state.current ?? chart.active,
    maximized: false,
  }
}
export function reduceWorkspace(state: Workspace, action: Action): Workspace {
  const { layout, current } = state
  switch (action.type) {
    case 'patch':
      return patchWorkspace(state, action.from, action.to) ?? state
    case 'restore':
      return action.state
    case 'join':
    case 'sync':
      return linkChange(state, action)
    case 'theme':
      return { ...state, theme: state.theme === 'dark' ? 'light' : 'dark' }
    case 'reply': {
      const panel = state.panels[action.id]
      if (panel?.kind !== 'chat') return state
      const next = applyReply(panel, action)
      return panel === next ? state : { ...state, panels: { ...state.panels, [action.id]: next } }
    }
    case 'edit':
      if (state.panels[action.id]?.kind !== action.panel.kind) return state
      return linkedEdit(state, action.id, action.panel)
    case 'dockList':
      return dockList(state, action.id, action.panel)
    case 'open': {
      const anchor = action.anchor && state.panels[action.anchor]
      let panel = action.panel
      if (panel.kind === 'chat' && anchor && action.anchor) {
        if (anchor === panel)
          panel = {
            kind: 'chat',
            stock: panel.stock,
            draft: panel.draft,
            model: panel.model,
            questions: [],
          }
        else if (anchor.kind === 'chart') panel = { ...panel, origin: action.anchor }
      }
      return {
        ...state,
        layout: insertTab(layout, action.id, action.anchor, 'center'),
        panels: { ...state.panels, [action.id]: panel },
        current: action.id,
      }
    }
    case 'move': {
      if (!locate(layout, action.id) || !locate(layout, action.anchor)) return state
      return {
        ...state,
        layout: insertTab(layout, action.id, action.anchor, action.where),
        current: action.id,
        maximized: false,
      }
    }
    case 'close': {
      if (!layout || !state.panels[action.id]) return state
      const remaining = removeTab(layout, action.id)
      const panels = { ...state.panels }
      delete panels[action.id]
      const members = { ...state.links.members }
      delete members[action.id]
      const neighbor = locate(layout, action.id)?.tabs.find((id) => id !== action.id)
      const next = neighbor ? locate(remaining, neighbor)?.active : groups(remaining)[0]?.active
      return {
        ...state,
        layout: remaining,
        links: remaining ? { ...state.links, members } : unlinked,
        panels,
        current: current === action.id ? (next ?? null) : current,
        maximized: state.maximized && !!remaining,
      }
    }
    case 'maximize':
    case 'select': {
      if (!layout || !state.panels[action.id]) return state
      if (action.type === 'select' && action.id === current) return state
      return {
        ...state,
        current: action.id,
        layout: activate(layout, action.id),
        maximized: action.type === 'maximize' ? !state.maximized : state.maximized,
      }
    }
    case 'resize':
      return layout ? { ...state, layout: resize(layout, action.path, action.ratio) } : state
    case 'merge':
      return current
        ? {
            ...state,
            layout: { kind: 'group', tabs: tabIds(layout), active: current },
            maximized: false,
          }
        : state
    case 'arrange':
      return arrange(state)
  }
}

// Rebase unrelated edits (e.g. a new chat delta) without reverting them when undoing the layout.
export function patchWorkspace(
  current: Workspace,
  from: Workspace,
  to: Workspace,
): Workspace | null {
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
