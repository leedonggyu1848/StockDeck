import { lazy, Suspense, useState } from 'react'
import { Button, Dialog } from '@/ui'
import type { TabId } from '../workspace/layout.ts'
import { createPanel, newTab } from '../workspace/state.ts'
import { selectPricing } from '../chart/options.ts'
import { useCommands } from '../workspace/commands.tsx'
import { live } from './mode.ts'
import type { Market } from './rankings.ts'
import { MarketSummary } from './MarketSummary.tsx'
import './board.css'

// 배포 중 이전 파일 경로가 사라져도 열어 둔 작업공간은 계속 쓸 수 있다.
const Board = lazy(() =>
  import('./MarketContents.tsx').catch(() => ({
    default: () => (
      <p role="alert">
        시장 화면을 불러오지 못했어요. 서버 연결을 확인하고 페이지를 새로고침하세요.
      </p>
    ),
  })),
)

export function MarketBoard({ anchor }: { anchor: TabId | null }) {
  const dispatch = useCommands()
  const [selected, setSelected] = useState<{ market: Market; brief: boolean } | null>(null)
  const showMarket = (market: Market) => setSelected({ market, brief: false })
  return (
    <>
      <Button
        icon="grid"
        className="board-trigger"
        aria-label="시장 한눈에"
        title="시장 한눈에"
        onClick={() => showMarket('전체')}
      >
        <span>시장 한눈에</span>
      </Button>
      {live && (
        <>
          <Button
            icon="report"
            className="daily-trigger"
            aria-haspopup="dialog"
            onClick={() => setSelected({ market: '전체', brief: true })}
          >
            하루 요약
          </Button>
          <MarketSummary select={showMarket} />
        </>
      )}
      {selected && (
        <Dialog title="시장 한눈에" wide close={() => setSelected(null)}>
          <Suspense fallback={<p role="status">시장 화면을 준비하고 있어요.</p>}>
            <Board
              initial={selected.market}
              initialBrief={selected.brief}
              dock={(panel) => {
                dispatch({ type: 'dockList', id: newTab(), panel })
                setSelected(null)
              }}
              present={(stock, kind, codes, time) => {
                let panel = createPanel(kind, stock)
                if (panel.kind === 'chart' && live) {
                  panel = { ...panel, display: selectPricing(panel.display, 'krx-raw') }
                  if (time !== undefined)
                    panel.target = { kind: '시장 기준일', time, pending: true }
                }
                if (panel.kind === 'chart' && codes) panel.compare = { codes, anchor: null }
                dispatch({
                  type: 'open',
                  anchor,
                  id: newTab(),
                  panel,
                })
                setSelected(null)
              }}
            />
          </Suspense>
        </Dialog>
      )}
    </>
  )
}
