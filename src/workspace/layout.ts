// A tab is independent of its position. A group is addressed by any tab it contains.
export type TabId = `tab-${string}`
export type Group = { kind: 'group'; tabs: readonly TabId[]; active: TabId }
export type Axis = 'row' | 'column'
export type Layout =
  Group | { kind: 'split'; axis: Axis; ratio: number; first: Layout; second: Layout }
export type Destination = 'center' | 'before' | 'after' | 'left' | 'top' | 'right' | 'bottom'

export const splitGap = 5
export function minimum(node: Layout, axis: Axis): number {
  if (node.kind === 'group') return axis === 'row' ? 314 : 215
  const first = minimum(node.first, axis)
  const second = minimum(node.second, axis)
  return axis === node.axis ? first + second + splitGap : Math.max(first, second)
}

export function group(id: TabId): Group {
  return { kind: 'group', tabs: [id], active: id }
}

export function groups(node: Layout | null): Group[] {
  if (!node) return []
  return node.kind === 'group' ? [node] : [...groups(node.first), ...groups(node.second)]
}

export function tabIds(node: Layout | null): TabId[] {
  return groups(node).flatMap((g) => g.tabs)
}

export function locate(node: Layout | null, id: TabId) {
  return groups(node).find((g) => g.tabs.includes(id))
}

function transform(node: Layout, id: TabId, edit: (g: Group) => Layout | null): Layout | null {
  if (node.kind === 'group') return node.tabs.includes(id) ? edit(node) : node
  const first = transform(node.first, id, edit)
  const second = transform(node.second, id, edit)
  if (!first || !second) return first ?? second
  return first === node.first && second === node.second ? node : { ...node, first, second }
}

export function activate(node: Layout, id: TabId) {
  return transform(node, id, (g) => (g.active === id ? g : { ...g, active: id })) ?? node
}

export function removeTab(node: Layout, id: TabId) {
  return transform(node, id, (g) => {
    const tabs = g.tabs.filter((t) => t !== id)
    const next = tabs[g.tabs.indexOf(id)] ?? tabs.at(-1)
    return next ? { kind: 'group', tabs, active: g.active === id ? next : g.active } : null
  })
}

export function insertTab(
  node: Layout | null,
  id: TabId,
  anchor: TabId | null,
  where: Destination,
): Layout {
  if (!node) return group(id)
  const target = anchor ?? groups(node)[0]?.active
  if (!target || id === target || !locate(node, target)) return node
  const rest = removeTab(node, id)
  if (!rest) return group(id)
  return (
    transform(rest, target, (g) => {
      if (where === 'center' || where === 'before' || where === 'after') {
        const tabs = [...g.tabs]
        const index =
          where === 'center' ? tabs.length : tabs.indexOf(target) + Number(where === 'after')
        tabs.splice(index, 0, id)
        return { kind: 'group', tabs, active: id }
      }
      const prepend = where === 'left' || where === 'top'
      return {
        kind: 'split',
        axis: where === 'left' || where === 'right' ? 'row' : 'column',
        ratio: 0.5,
        first: prepend ? group(id) : g,
        second: prepend ? g : group(id),
      }
    }) ?? node
  )
}

export function resize(node: Layout, path: string, ratio: number): Layout {
  if (node.kind === 'group') return node
  if (path === '') return { ...node, ratio: Math.min(0.95, Math.max(0.05, ratio)) }
  const side = path.startsWith('0') ? 'first' : 'second'
  return { ...node, [side]: resize(node[side], path.slice(1), ratio) }
}

export function defaultLayout(chart: Group, company: Group, chat: Group): Layout {
  return {
    kind: 'split',
    axis: 'row',
    ratio: 0.66,
    first: chart,
    second: {
      kind: 'split',
      axis: 'column',
      ratio: 0.43,
      first: company,
      second: chat,
    },
  }
}

export function isTabId(value: unknown): value is TabId {
  return typeof value === 'string' && /^tab-[a-z0-9-]{1,60}$/.test(value)
}

export function readLayout(value: unknown, seen = new Set<TabId>()): Layout | null {
  if (!value || typeof value !== 'object' || !('kind' in value)) return null
  if (
    value.kind === 'group' &&
    'active' in value &&
    isTabId(value.active) &&
    'tabs' in value &&
    Array.isArray(value.tabs)
  ) {
    const tabs: TabId[] = []
    for (const id of value.tabs) {
      if (!isTabId(id) || seen.has(id)) return null
      seen.add(id)
      tabs.push(id)
    }
    return tabs.includes(value.active) ? { kind: 'group', tabs, active: value.active } : null
  }
  if (
    value.kind === 'split' &&
    'axis' in value &&
    (value.axis === 'row' || value.axis === 'column') &&
    'first' in value &&
    'second' in value &&
    'ratio' in value &&
    typeof value.ratio === 'number' &&
    value.ratio >= 0.05 &&
    value.ratio <= 0.95
  ) {
    const first = readLayout(value.first, seen),
      second = readLayout(value.second, seen)
    if (first && second)
      return { kind: 'split', axis: value.axis, first, second, ratio: value.ratio }
  }
  return null
}
