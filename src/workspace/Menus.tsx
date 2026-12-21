import { WorkspaceDialog } from './WorkspaceDialog.tsx'
import type { Workspace } from './state.ts'
import { useState } from 'react'
import { Icon } from '../ui/Icon.tsx'
import { Popover } from '../ui/Popover.tsx'
import { useCommands } from './commands.tsx'
import type { TabId } from './layout.ts'
import { createPanel, labels, newTab, type Panel } from './state.ts'

type AddProps = { anchor: TabId | null; active?: Panel; global?: boolean }

export function AddButton({ anchor, active, global = false }: AddProps) {
  const dispatch = useCommands()
  return (
    <Popover
      label={global ? '창 추가' : '탭 추가'}
      align={global ? 'right' : 'left'}
      className={global ? 'primary add-window' : 'icon-btn'}
      trigger={
        <>
          <Icon name="plus" />
          {global && <span>창 추가</span>}
        </>
      }
      popupClass="add-popup"
    >
      {(close) => (
        <>
          <div className="menu-label">새 탭 열기</div>
          {(['chart', 'company', 'chat'] as const).map((kind) => (
            <button
              className="menu-item"
              key={kind}
              onClick={() => {
                dispatch({
                  type: 'open',
                  anchor,
                  id: newTab(),
                  panel: createPanel(kind, active?.stock),
                })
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

export function TabOptions({ id, panel }: { id: TabId; panel: Panel }) {
  const dispatch = useCommands()
  return (
    <Popover label="창 메뉴" align="right" trigger={<Icon name="more" />}>
      {(close) => (
        <>
          <button
            className="menu-item"
            onClick={() => {
              dispatch({ type: 'open', anchor: id, id: newTab(), panel })
              close()
            }}
          >
            <Icon name="duplicate" />탭 복제
          </button>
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
