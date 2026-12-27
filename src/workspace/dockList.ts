import type { StockListState } from '../market/stockList.ts'
import { group, groups, insertTab, type Layout, type TabId } from './layout.ts'
import { colors, defaults, stockPeers, type Links } from './links.ts'
import type { Workspace } from './state.ts'

// 원래 탭의 연결·도형은 그대로 두고, 보이는 차트나 목록과 선택 종목만 공유한다.
function shareStock(links: Links, id: TabId, peer: TabId) {
  const { members, groups } = links
  const color = members[peer]
  if (color) {
    if (!(groups[color] ?? defaults).includes('종목')) return links
    return { ...links, members: { ...members, [id]: color } }
  }
  const used = Object.values(members)
  const free = colors.find((c) => !used.includes(c) && !groups[c])
  if (!free) return links
  return {
    members: { ...members, [peer]: free, [id]: free },
    groups: { ...groups, [free]: ['종목'] },
  }
}

export function dockList(state: Workspace, id: TabId, panel: StockListState): Workspace {
  const { current, panels, layout } = state
  const visible = groups(layout).map((g) => g.active)
  const find = (kind: 'market' | 'chart' | 'company') =>
    current && panels[current]?.kind === kind
      ? current
      : visible.find((tab) => panels[tab]?.kind === kind)
  const existing = find('market')
  const peer =
    existing && stockPeers(state, existing).length ? existing : (find('chart') ?? find('company'))
  const links = peer ? shareStock(state.links, id, peer) : state.links
  const stock = peer && links.members[id] ? panels[peer]?.stock : undefined
  let next: Layout = group(id)
  if (existing) next = insertTab(layout, id, existing, 'center')
  else if (layout) next = { kind: 'split', axis: 'row', ratio: 0.25, first: next, second: layout }
  return {
    ...state,
    current: id,
    layout: next,
    maximized: false,
    links,
    panels: { ...panels, [id]: stock ? { ...panel, stock } : panel },
  }
}
