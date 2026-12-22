import { sourceLabel } from '../market/connectionState.ts'
import type { TabId } from './layout.ts'
import { labels, type Workspace } from './state.ts'

type Entry = { id: TabId; name: string; detail: string }

function duplicates(entries: Entry[]) {
  const groups = new Map<string, Entry[]>()
  for (const entry of entries) {
    const title = entry.name + ' · ' + entry.detail
    const same = groups.get(title)
    if (same) same.push(entry)
    else groups.set(title, [entry])
  }
  return [...groups.values()].filter((group) => group.length > 1)
}

// 좁은 화면에서 모든 창이 한 그룹에 모이면 같은 기준으로 이름을 다시 구분한다.
export function tabTitles(tabs: readonly TabId[], panels: Workspace['panels']) {
  const entries = tabs.flatMap((id) => {
    const panel = panels[id]
    if (!panel) return []
    const detail = panel.kind === 'chart' ? panel.interval + '봉' : labels[panel.kind]
    return [{ id, name: panel.stock.name, detail }]
  })
  for (const group of duplicates(entries)) {
    for (const entry of group) {
      const panel = panels[entry.id]
      if (panel?.kind === 'chart')
        entry.detail += ' · ' + sourceLabel(panel.interval, panel.display, panel.stock)
    }
  }
  // 같은 설정을 복제한 경우와 같은 종목의 대화는 본문과 초안을 노출하지 않고 구별한다.
  for (const group of duplicates(entries)) {
    group.forEach((entry, index) => {
      entry.detail += ' ' + (index + 1)
    })
  }
  return new Map(
    entries.map(({ id, name, detail }) => [id, { title: name + ' · ' + detail, detail }]),
  )
}
