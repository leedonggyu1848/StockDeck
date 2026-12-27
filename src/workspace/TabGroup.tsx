import { LinkMenu } from './LinkMenu.tsx'
import { defaults, stockPeers } from './links.ts'
import { useRef, useState, useLayoutEffect, type DragEvent } from 'react'
import { Button, IconButton, MenuItem, Icon, Popover } from '@/ui'
import { isTabId, type Group, type Destination, type TabId } from './layout.ts'
import { labels, type Workspace } from './state.ts'
import { tabTitles } from './tabTitles.ts'
import { AddButton, TabOptions } from './Menus.tsx'
import { useCommands } from './commands.tsx'
import { PanelView } from './PanelView.tsx'

const dragType = 'application/x-stockdeck-tab'
type Area = Exclude<Destination, 'before' | 'after'>
const hints = {
  center: '탭으로 이동',
  left: '왼쪽으로 분할',
  right: '오른쪽으로 분할',
  top: '위쪽으로 분할',
  bottom: '아래쪽으로 분할',
} satisfies Record<Area, string>

function dropArea(e: DragEvent<HTMLElement>): Area {
  const body = e.currentTarget.querySelector('.pane-content')
  if (!body) return 'center'
  const rect = body.getBoundingClientRect()
  const x = (e.clientX - rect.left) / rect.width
  const y = (e.clientY - rect.top) / rect.height
  if (y < 0) return 'center'
  if (x < 0.23) return 'left'
  if (x > 0.77) return 'right'
  if (y < 0.23) return 'top'
  if (y > 0.77) return 'bottom'
  return 'center'
}

function linkedTabs(state: Workspace, id: TabId) {
  const peers = stockPeers(state, id)
  return (['chart', 'company', 'market'] as const)
    .flatMap((kind) => {
      const count = peers.filter((t) => state.panels[t]?.kind === kind).length
      return count ? [labels[kind] + ' ' + count + '개'] : []
    })
    .join(', ')
}

type Props = { group: Group; state: Workspace; compact: boolean }
export function TabGroup({ group, state, compact }: Props) {
  const dispatch = useCommands()
  const [hint, setHint] = useState<Area | null>(null)
  const strip = useRef<HTMLDivElement>(null)
  const id = group.active
  const panel = state.panels[id]
  const selected = state.current === id
  const color = state.links.members[id]
  const crosshair =
    color && (state.links.groups[color] ?? defaults).includes('십자선') ? color : undefined

  const titles = tabTitles(group.tabs, state.panels)
  const tabCount = group.tabs.length
  useLayoutEffect(() => {
    const container = strip.current
    if (!container) return
    const measure = () => {
      const active = container.querySelector<HTMLElement>('.is-active')
      if (!active) return
      if (active.offsetLeft < container.scrollLeft) container.scrollLeft = active.offsetLeft
      else if (
        active.offsetLeft + active.offsetWidth >
        container.clientWidth + container.scrollLeft
      )
        container.scrollLeft = active.offsetLeft + active.offsetWidth - container.clientWidth
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(container)
    for (const child of container.children) observer.observe(child)
    return () => observer.disconnect()
  }, [id, tabCount])
  if (!panel) return null
  const canDrag = !compact && !state.maximized

  function drop(e: DragEvent, where: Destination, target: TabId) {
    e.preventDefault()
    e.stopPropagation()
    setHint(null)
    const source = e.dataTransfer.getData(dragType)
    if (!isTabId(source)) return
    const anchor = source === target ? group.tabs.find((tab) => tab !== source) : target
    if (anchor) dispatch({ type: 'move', id: source, anchor, where })
  }
  return (
    // 드롭 영역은 창 전체다. 키보드 사용자는 탭 메뉴에서 같은 이동 명령을 실행한다.
    // oxlint-disable-next-line jsx-a11y/no-noninteractive-element-interactions
    <section
      data-kind={panel.kind}
      className={'pane' + (selected ? ' focused' : '')}
      aria-label={titles.get(id)?.title}
      onDragOver={(e) => {
        if (!canDrag || !e.dataTransfer.types.includes(dragType)) return
        e.preventDefault()
        e.dataTransfer.dropEffect = 'move'
        setHint(dropArea(e))
      }}
      onDragLeave={(e) => {
        if (!(e.relatedTarget instanceof Node) || !e.currentTarget.contains(e.relatedTarget))
          setHint(null)
      }}
      onDrop={(e) => drop(e, dropArea(e), id)}
    >
      <div className="tab-bar">
        <div
          className="tabs"
          role="tablist"
          ref={strip}
          aria-label="열린 탭"
          onWheel={(e) => {
            if (strip.current) strip.current.scrollLeft += e.deltaY
          }}
        >
          {group.tabs.map((tab, index) => {
            const doc = state.panels[tab]
            if (!doc) return null
            const { title, detail } = titles.get(tab)!
            return (
              <div
                className={'tab' + (id === tab ? ' is-active' : '')}
                key={tab}
                draggable={canDrag}
                onDragStart={(e) => {
                  e.dataTransfer.effectAllowed = 'move'
                  e.dataTransfer.setData(dragType, tab)
                }}
                onDrop={(e) => {
                  const rect = e.currentTarget.getBoundingClientRect()
                  if (e.dataTransfer.getData(dragType) === tab) {
                    e.preventDefault()
                    e.stopPropagation()
                    setHint(null)
                    return
                  }
                  drop(e, e.clientX < rect.left + rect.width / 2 ? 'before' : 'after', tab)
                }}
                onDragOver={(e) => {
                  if (e.dataTransfer.types.includes(dragType)) {
                    e.stopPropagation()
                    e.preventDefault()
                    setHint(null)
                  }
                }}
              >
                <Button
                  className="tab-main"
                  role="tab"
                  aria-selected={id === tab}
                  onClick={() => dispatch({ type: 'select', id: tab })}
                  onDoubleClick={() => {
                    if (!compact) dispatch({ type: 'maximize', id: tab })
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Delete') dispatch({ type: 'close', id: tab })
                    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
                      e.preventDefault()
                      const next =
                        (index + (e.key === 'ArrowRight' ? 1 : -1) + group.tabs.length) %
                        group.tabs.length
                      const target = group.tabs[next]
                      if (target) {
                        dispatch({ type: 'select', id: target })
                        const tabs =
                          strip.current?.querySelectorAll<HTMLButtonElement>('[role=tab]')
                        tabs?.[next]?.focus()
                      }
                    }
                  }}
                  title={title}
                  aria-label={title}
                >
                  <Icon name={doc.kind} size={15} />
                  <span className="tab-title">
                    <span>{doc.stock.name}</span> · {detail}
                  </span>
                </Button>
                <IconButton
                  className="tab-close"
                  size={13}
                  label={title + ' 닫기'}
                  icon="close"
                  onClick={() => dispatch({ type: 'close', id: tab })}
                />
              </div>
            )
          })}
        </div>
        <AddButton anchor={id} active={panel} />
        <div className="push row pane-actions">
          {tabCount > 1 && (
            <Popover
              label="열린 탭 목록"
              popupClass="tab-list-popup"
              align="right"
              trigger={<Icon name="chevron" size={14} />}
            >
              {(close) => (
                <>
                  <div className="menu-label">열린 탭 · {tabCount}</div>
                  {group.tabs.map((item, index) => {
                    const doc = state.panels[item]
                    if (!doc) return null
                    const { title } = titles.get(item)!
                    return (
                      <MenuItem
                        key={item}
                        aria-label={title}
                        title={title}
                        onClick={() => {
                          dispatch({ type: 'select', id: item })
                          close()
                        }}
                      >
                        <small>{index + 1}</small>
                        <Icon name={doc.kind} />
                        <span>{title}</span>
                        {item === id && <Icon name="check" />}
                      </MenuItem>
                    )
                  })}
                </>
              )}
            </Popover>
          )}

          {panel.kind !== 'chat' && panel.kind !== 'report' && (
            <LinkMenu id={id} links={state.links} stockOnly={panel.kind !== 'chart'} />
          )}
          {!compact && (
            <IconButton
              size={14}
              icon={state.maximized ? 'restore' : 'maximize'}
              label={state.maximized ? '창 복원' : '창 확대'}
              onClick={() => dispatch({ type: 'maximize', id })}
            />
          )}
          {!compact && <TabOptions id={id} panel={panel} />}
        </div>
      </div>
      <div
        className="pane-content"
        role="tabpanel"
        onPointerDownCapture={() => {
          if (!selected) dispatch({ type: 'select', id })
        }}
        onFocusCapture={() => {
          if (!selected) dispatch({ type: 'select', id })
        }}
      >
        <PanelView
          canMaximize={!compact && !state.maximized}
          crosshair={crosshair}
          linked={panel.kind === 'market' ? linkedTabs(state, id) : ''}
          key={id}
          id={id}
          panel={panel}
          theme={state.theme}
        />
      </div>
      {hint && <div className={'drop-zone zone-' + hint}>{hints[hint]}</div>}
    </section>
  )
}
