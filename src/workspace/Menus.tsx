import { WorkspaceDialog } from './WorkspaceDialog.tsx'
import type { Workspace } from './state.ts'
import { useState } from 'react'
import { Icon } from '../ui/Icon.tsx'
import { Popover } from '../ui/Popover.tsx'
import { useCommands } from './commands.tsx'
import type { Group, TabId } from './layout.ts'
import { createPanel, labels, newTab, type Panel } from './state.ts'

type AddProps = { anchor: TabId | null; active?: Panel; global?: boolean }

export function AddButton({ anchor, active, global = false }: AddProps) {
  const dispatch = useCommands()
  const [where, setWhere] = useState<'center' | 'right' | 'bottom'>('center')
  return (
    <Popover
      label={global ? '창 추가' : '탭 추가'}
      align={global ? 'right' : 'left'}
      className={global ? 'primary add-window' : 'icon-btn'}
      trigger={
        <>
          <Icon name="plus" />
          {global && '창 추가'}
        </>
      }
      popupClass="add-popup"
    >
      {(close) => (
        <>
          <div className="menu-label">새 창 열기</div>
          {active && (
            <div className="mode-options">
              {(['center', 'right', 'bottom'] as const).map((position, i) => (
                <button
                  key={position}
                  aria-pressed={position === where}
                  onClick={() => setWhere(position)}
                >
                  {['새 탭', '오른쪽', '아래쪽'][i]}
                </button>
              ))}
            </div>
          )}
          {(['chart', 'company', 'chat'] as const).map((kind) => (
            <button
              className="menu-item"
              key={kind}
              onClick={() => {
                dispatch({
                  type: 'open',
                  anchor,
                  id: newTab(),
                  where,
                  panel: createPanel(kind, active?.stock),
                })
                setWhere('center')
                close()
              }}
            >
              <Icon name={kind} size={17} />
              {labels[kind]}
            </button>
          ))}
        </>
      )}
    </Popover>
  )
}

export function TabOptions({ group, panel }: { group: Group; panel: Panel }) {
  const dispatch = useCommands()
  const id = group.active
  const sibling = group.tabs.find((tab) => tab !== id)
  return (
    <Popover label="창 메뉴" align="right" trigger={<Icon name="more" />}>
      {(close) => (
        <>
          <button
            className="menu-item"
            onClick={() => {
              dispatch({ type: 'open', anchor: id, id: newTab(), where: 'center', panel })
              close()
            }}
          >
            <Icon name="duplicate" />탭 복제
          </button>
          {(['right', 'bottom'] as const).map((where) => (
            <button
              key={where}
              className="menu-item"
              onClick={() => {
                if (sibling) dispatch({ type: 'move', id, anchor: sibling, where })
                else dispatch({ type: 'open', anchor: id, id: newTab(), where, panel })
                close()
              }}
            >
              <Icon name={where} />
              {where === 'right' ? '오른쪽' : '아래쪽'}으로 {sibling ? '분할' : '복제'}
            </button>
          ))}
          <hr />
          <button
            className="menu-item"
            onClick={() => {
              close()
              dispatch({ type: 'close', id })
            }}
          >
            <Icon name="close" />탭 닫기
          </button>
        </>
      )}
    </Popover>
  )
}

export function LayoutMenu({ state }: { state: Workspace }) {
  const [manage, show] = useState(false)
  const dispatch = useCommands()
  return (
    <>
      {manage && <WorkspaceDialog state={state} close={() => show(false)} />}
      <Popover
        label="레이아웃"
        align="right"
        className="layout-button"
        trigger={
          <>
            <Icon name="layout" />
            <span>레이아웃</span>
            <Icon name="chevron" size={13} />
          </>
        }
      >
        {(close) => (
          <>
            <button
              className="menu-item"
              onClick={() => {
                close()
                show(true)
              }}
            >
              <Icon name="save" />
              작업공간 저장 · 불러오기
            </button>
            <hr />
            <div className="menu-label">창 배치</div>
            <button
              className="menu-item"
              onClick={() => {
                dispatch({ type: 'arrange' })
                close()
              }}
            >
              <Icon name="layout" />
              기본 배치로 정리
            </button>
            <button
              className="menu-item"
              onClick={() => {
                dispatch({ type: 'merge' })
                close()
              }}
            >
              <Icon name="layers" />한 그룹에 모으기
            </button>
          </>
        )}
      </Popover>
    </>
  )
}
