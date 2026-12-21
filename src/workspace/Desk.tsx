import { useSyncExternalStore, type PointerEvent } from 'react'
import { locate, tabIds, type Axis, type Layout } from './layout.ts'
import type { Workspace } from './state.ts'
import { useCommands } from './commands.tsx'
import { TabGroup } from './TabGroup.tsx'
import { AddButton } from './Menus.tsx'

const gap = 5
function minimum(node: Layout, axis: Axis): number {
  if (node.kind === 'group') return axis === 'row' ? 314 : 215
  const first = minimum(node.first, axis)
  const second = minimum(node.second, axis)
  return axis === node.axis ? first + second + gap : Math.max(first, second)
}
type BranchProps = { node: Layout; path: string; state: Workspace }
function Branch({ node, path, state }: BranchProps) {
  const dispatch = useCommands()
  if (node.kind === 'group') return <TabGroup group={node} state={state} compact={false} />
  const row = node.axis === 'row'
  const first = minimum(node.first, node.axis)
  const second = minimum(node.second, node.axis)
  const size = `clamp(${first}px, calc((100% - ${gap}px) * ${node.ratio}), 100% - ${second + gap}px)`
  const set = (ratio: number) => dispatch({ type: 'resize', path, ratio })
  function adjust(e: PointerEvent<HTMLDivElement>) {
    if (!e.currentTarget.hasPointerCapture(e.pointerId)) return
    const parent = e.currentTarget.parentElement?.getBoundingClientRect()
    if (!parent) return
    const length = (row ? parent.width : parent.height) - gap
    const position = (row ? e.clientX - parent.left : e.clientY - parent.top) - gap / 2
    set(Math.max(first, Math.min(length - second, position)) / length)
  }
  return (
    <div className={'split split-' + node.axis}>
      <div className="branch" style={{ flex: '0 0 ' + size }}>
        <Branch state={state} node={node.first} path={path + '0'} />
      </div>
      <div
        className="sash"
        style={{ flexBasis: gap }}
        role="separator"
        aria-label={row ? '창 너비 조절' : '창 높이 조절'}
        tabIndex={0}
        aria-orientation={row ? 'vertical' : 'horizontal'}
        aria-valuenow={Math.round(node.ratio * 100)}
        onPointerDown={(e) => {
          e.preventDefault()
          e.currentTarget.setPointerCapture(e.pointerId)
        }}
        onPointerMove={adjust}
        onDoubleClick={() => set(0.5)}
        onKeyDown={(e) => {
          if (e.key === (row ? 'ArrowLeft' : 'ArrowUp')) {
            e.preventDefault()
            set(node.ratio - 0.05)
          }
          if (e.key === (row ? 'ArrowRight' : 'ArrowDown')) {
            e.preventDefault()
            set(node.ratio + 0.05)
          }
        }}
      />
      <div className="branch">
        <Branch state={state} node={node.second} path={path + '1'} />
      </div>
    </div>
  )
}

const compactMedia = matchMedia('(max-width: 760px)')
const subscribe = (listener: () => void) => {
  compactMedia.addEventListener('change', listener)
  return () => compactMedia.removeEventListener('change', listener)
}

export function Desk({ state }: { state: Workspace }) {
  const compact = useSyncExternalStore(subscribe, () => compactMedia.matches)
  const { layout, current } = state
  if (!layout || !current)
    return (
      <main className="empty-desk">
        <img width={42} src="/stockdeck.svg" alt="" />
        <h2>새 탭을 열어 보세요</h2>
        <AddButton anchor={null} global />
      </main>
    )
  if (compact || state.maximized) {
    const single = { kind: 'group', active: current, tabs: tabIds(layout) } as const
    return (
      <main className="desk">
        <TabGroup
          state={state}
          group={compact ? single : (locate(layout, current) ?? single)}
          compact={compact}
        />
      </main>
    )
  }
  return (
    <main className="desk">
      <div
        className="branch"
        style={{ minWidth: minimum(layout, 'row'), minHeight: minimum(layout, 'column') }}
      >
        <Branch state={state} node={layout} path="" />
      </div>
    </main>
  )
}
