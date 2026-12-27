import { ChatRuntime } from './chat/runtime.tsx'
import { CompanyVisits } from './company/visits.tsx'
import { MarketBoard } from './market/MarketBoard.tsx'
import { MarketStatus } from './market/Connection.tsx'
import { live } from './market/mode.ts'
import { hasToss } from './market/data.ts'
import { useEffect, useInsertionEffect, useReducer, useState } from 'react'
import { day } from './market/format.ts'
import { sampleEnd } from './market/mock.ts'
import { IconButton, Icon, Popover } from '@/ui'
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
            <Popover
              label="사용 방법"
              align="right"
              trigger={<Icon name="help" size={18} />}
              popupClass="help"
            >
              {() => (
                <>
                  <b>워크스페이스 사용 방법</b>
                  <p>
                    + 버튼으로 새 탭을 여세요. 탭을 다른 창 가운데로 끌면 합쳐지고 가장자리에 놓으면
                    분할돼요.
                  </p>
                  <p>
                    탭을 더블클릭하면 확대하거나 원래 배치로 돌아가요. 창 경계는 드래그하거나 화살표
                    키로 조절할 수 있어요.
                  </p>
                  <p>
                    레이아웃에서 4분할 같은 배치를 열고 저장하세요. 탭 막대의 사슬 버튼에서 같은
                    색을 고르면 여러 창의 종목과 차트 시점을 맞출 수 있어요.
                  </p>
                  <p>
                    차트에서 휠로 확대하고 드래그로 이동해요. 왼쪽의 … 버튼을 누르면 모든 그리기
                    도구가 보여요. 상단 보조지표에서 지표를 찾거나 직접 수식을 입력하세요.
                  </p>
                  <p>
                    구간 분석 도구로 기간을 드래그하면 통계와 유사 패턴을 볼 수 있어요. 상단
                    백테스트에서 매매 조건을 입력하고 차트에 체결을 표시해 보세요.
                  </p>
                  <p>
                    AI 채팅에 질문하면 연결된 AI에 질문과 차트 요약, 요청한 자료가 전송돼요. 답변의
                    실행 버튼으로 차트와 보고서를 열고, 대화 기록에서 이전 질문을 이어가세요.
                  </p>
                  <p>
                    {!live
                      ? '예시 데이터 모드예요.'
                      : hasToss
                        ? '차트는 수정주가로 열려요. 원주가가 필요하면 차트 유형에서 선택하세요. 분봉은 기간 버튼으로 조회하고, 회사정보에서 호가·수급·공시를 확인하세요.'
                        : 'KRX 일봉을 사용해요. 분봉·호가·수급을 보려면 토스증권 인증 정보를 설정하세요.'}{' '}
                    창 구성과 대화가 이 브라우저에 저장돼요.
                  </p>
                </>
              )}
            </Popover>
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
