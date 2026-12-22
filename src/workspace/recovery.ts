import { findListing, samsung, type Listing } from '../market/catalog.ts'
import { isRecord, oneOf } from '../validation.ts'
import {
  groups,
  isTabId,
  locate,
  readLayout,
  removeTab,
  tabIds,
  type Layout,
  type TabId,
} from './layout.ts'
import { readLinks, unlinked } from './links.ts'
import { initialWorkspace, labels, type Panel, type Workspace } from './state.ts'
import { restorePanel, storageKey } from './storage.ts'

const prefix = storageKey + '.recovery.'

// 같은 실패로 다시 열 때 중복 저장하지 않고, 서로 다른 원본은 따로 보관한다.
export function preserveOriginal(source: string) {
  try {
    for (let n = 1; ; n++) {
      const key = prefix + n
      const previous = localStorage.getItem(key)
      if (previous === source) return true
      if (previous === null) {
        localStorage.setItem(key, source)
        return localStorage.getItem(key) === source
      }
    }
  } catch {
    return false
  }
}

export function originals() {
  const entries: string[] = []
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i)
      if (key?.startsWith(prefix)) entries.push(key)
    }
  } catch {
    return []
  }
  return entries.sort()
}

type Damage = {
  id: TabId
  title: string
  code: string
  replace?: (stock: Listing) => Panel | null
}

function inspect(id: TabId, value: unknown): Damage {
  if (!isRecord(value)) return { id, title: id, code: '' }
  const code = typeof value.stock === 'string' ? value.stock : ''
  const kind = value.kind
  const title = oneOf(kind, ['chart', 'company', 'chat', 'report'] as const) ? labels[kind] : id
  const replace = (stock: Listing) => restorePanel({ ...value, stock: stock.code })
  // 기존 보고서를 다른 종목의 보고서로 바꾸지 않는다.
  return !findListing(code) && kind !== 'report' && replace(samsung)
    ? { id, title, code, replace }
    : { id, title, code }
}

export function planRecovery(source: string) {
  let data: unknown
  try {
    data = JSON.parse(source)
  } catch {
    data = null
  }
  const saved = isRecord(data) ? data : {}
  const values = isRecord(saved.panels) ? saved.panels : {}
  const layout = readLayout(saved.layout)
  const ids = layout ? tabIds(layout) : Object.keys(values).filter(isTabId)
  const valid: Workspace['panels'] = {}
  const invalid: Damage[] = []
  for (const id of ids) {
    const panel = restorePanel(values[id])
    if (panel) valid[id] = panel
    else invalid.push(inspect(id, values[id]))
  }
  function recover(replacements: Workspace['panels']): Workspace {
    const theme = saved.theme === 'light' ? 'light' : 'dark'
    if (!ids.length) return { ...initialWorkspace(), theme }
    const panels = { ...valid }
    let next: Layout | null = layout
    for (const { id } of invalid) {
      const panel = replacements[id]
      if (panel) panels[id] = panel
      else if (next) next = removeTab(next, id)
    }
    if (!layout) {
      const tabs = ids.filter((id) => panels[id])
      const active = isTabId(saved.current) && panels[saved.current] ? saved.current : tabs[0]
      if (active) next = { kind: 'group', tabs, active }
    }
    const current =
      isTabId(saved.current) && locate(next, saved.current)?.active === saved.current
        ? saved.current
        : (groups(next)[0]?.active ?? null)
    return {
      panels,
      current,
      theme,
      layout: next,
      maximized: current !== null && current === saved.current && saved.maximized === true,
      links: readLinks(saved.links, panels) ?? unlinked,
    }
  }
  return { valid, invalid, recover }
}
