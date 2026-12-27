import { ChatRuntime } from './chat/runtime.tsx'
import { CompanyVisits } from './company/visits.tsx'
import { MarketBoard } from './market/MarketBoard.tsx'
import { MarketStatus } from './market/Connection.tsx'
import { live } from './market/mode.ts'
import { hasToss } from './market/data.ts'
import { useEffect, useInsertionEffect, useReducer, useState } from 'react'
import { day } from './market/format.ts'
import { sampleEnd } from './market/mock.ts'
import { IconButton } from '@/ui'
import { Help } from './workspace/Help.tsx'
import { Desk } from './workspace/Desk.tsx'
import { AddButton, LayoutMenu } from './workspace/Menus.tsx'
import { Commands } from './workspace/commands.tsx'
import { reduceWorkspace, type Workspace } from './workspace/state.ts'
import { loadWorkspace, serialize, storageKey, type Startup } from './workspace/storage.ts'
import { WorkspaceRecovery } from './workspace/WorkspaceRecovery.tsx'
import './workspace/workspace.css'

function useWorkspaceSave(state: Workspace, blocked: boolean) {
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    if (blocked) return
    const save = () => {
      try {
        localStorage.setItem(storageKey, serialize(state))
        setFailed(false)
      } catch {
        setFailed(true)
      }
    }
    let idle: number | undefined
    const timer = window.setTimeout(() => {
      if (window.requestIdleCallback) idle = window.requestIdleCallback(save, { timeout: 400 })
      else save()
    }, 180)
    window.addEventListener('pagehide', save)
    return () => {
      clearTimeout(timer)
      if (idle !== undefined) window.cancelIdleCallback(idle)
      window.removeEventListener('pagehide', save)
    }
  }, [state, blocked])
  return blocked || failed
}

export function App() {
  const [startup, setStartup] = useState(loadWorkspace)
  if (startup.damaged !== undefined)
    return <WorkspaceRecovery source={startup.damaged} open={setStartup} />
  return <WorkspaceView {...startup} />
}

function WorkspaceView({ state: initial, blocked }: Startup) {
  const [state, dispatch] = useReducer(reduceWorkspace, initial)
  const failed = useWorkspaceSave(state, blocked)
  const active = state.current ? state.panels[state.current] : undefined
  const dark = state.theme === 'dark'
  useInsertionEffect(() => {
    document.documentElement.dataset.theme = state.theme
  }, [state.theme])
  return (
    <Commands.Provider value={dispatch}>
      <div className="app">
        <header className="topbar row">
          <div className="brand row">
            <img src="/stockdeck.svg" alt="" width="28" height="28" />
            StockDeck
          </div>
          <span className="divider" />
          <MarketBoard anchor={state.current} />
          <div className="push row">
            <AddButton anchor={state.current} active={active} global />
            <LayoutMenu state={state} />
            <span className="divider" />
            <IconButton
              icon={dark ? 'sun' : 'moon'}
              size={18}
              label={dark ? '라이트 모드' : '다크 모드'}
              onClick={() => dispatch({ type: 'theme' })}
            />
            <Help />
          </div>
        </header>
        <ChatRuntime state={state}>
          <CompanyVisits panels={state.panels}>
            <Desk state={state} />
          </CompanyVisits>
        </ChatRuntime>
        <footer className="status row">
          {live ? (
            <MarketStatus />
          ) : (
            <>
              <span className="status-dot" />
              목데이터
              <span className="divider" />
              {day(sampleEnd)} 기준
            </>
          )}
          <span className="push" role="status">
            {failed ? '저장 불가 · 현재 창에서만 유지' : '로컬 자동 저장'}
          </span>
          <span className="divider" />
          <span className="market-currency">{live && hasToss ? '국내 주식' : 'KRX'} · KRW</span>
        </footer>
      </div>
    </Commands.Provider>
  )
}
