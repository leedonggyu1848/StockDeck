import { useEffect, useMemo, useState } from 'react'
import { Button, download, FormStack, StockSearch } from '@/ui'
import { planRecovery, preserveOriginal } from './recovery.ts'
import { labels, type Panel } from './state.ts'
import type { TabId } from './layout.ts'
import type { Startup } from './storage.ts'

export function exportOriginal(source: string) {
  download(new Blob([source], { type: 'application/json' }), 'StockDeck-작업공간-복구원본.json')
}

export function WorkspaceRecovery({
  source,
  open,
}: {
  source: string
  open: (startup: Startup) => void
}) {
  const { valid, invalid, recover } = useMemo(() => planRecovery(source), [source])
  const [backedUp, setBackedUp] = useState<boolean>()
  const [choices, setChoices] = useState<Partial<Record<TabId, Panel | null>>>({})
  useEffect(() => {
    const frame = requestAnimationFrame(() => setBackedUp(preserveOriginal(source)))
    return () => cancelAnimationFrame(frame)
  }, [source])
  const panels = Object.values(valid)
  const unresolved = invalid.some(({ id }) => choices[id] === undefined)
  function apply() {
    const selected: Partial<Record<TabId, Panel>> = {}
    for (const { id } of invalid) {
      const panel = choices[id]
      if (panel) selected[id] = panel
    }
    open({ state: recover(selected), blocked: !backedUp })
  }
  return (
    <main className="workspace-recovery">
      <FormStack>
        <h1>작업공간 복구</h1>
        <p>
          {invalid.length
            ? '일부 탭을 복원하지 못했어요. 해당 탭의 종목을 다시 지정하거나 탭을 닫아 주세요.'
            : panels.length
              ? '창 배치나 연결 설정을 읽을 수 없어 정상 탭을 모아 열어요.'
              : '저장한 작업공간을 읽을 수 없어 기본 배치로 열어요.'}
        </p>
        {panels.length > 0 && (
          <small>
            복원 가능한 탭 {panels.length}개 ·{' '}
            {panels.map((panel) => panel && panel.stock.name + ' ' + labels[panel.kind]).join(', ')}
          </small>
        )}
        {invalid.map(({ id, title, code, replace }) => {
          const choice = choices[id]
          return (
            <section key={id} className="recovery-panel">
              <b>
                {title} {code}
              </b>
              <small>
                {replace
                  ? '현재 목록과 보관 목록에서 종목을 찾지 못했어요.'
                  : '저장한 탭의 정보를 읽을 수 없어요.'}
              </small>
              <div className="row wrap">
                {choice === null ? (
                  <span>닫을 탭</span>
                ) : (
                  replace && (
                    <StockSearch
                      label={title + ' 복구 종목 검색'}
                      stock={choice?.stock ?? null}
                      onSelect={(stock) => setChoices({ ...choices, [id]: replace(stock) })}
                    />
                  )
                )}
                <Button
                  variant="secondary"
                  onClick={() =>
                    setChoices({ ...choices, [id]: choice === null ? undefined : null })
                  }
                >
                  {choice === null ? '닫기 취소' : '이 탭 닫기'}
                </Button>
              </div>
            </section>
          )
        })}
        {backedUp === true && (
          <small>
            원본을 이 브라우저에 별도로 보관했어요. 복구 후에도 작업공간 메뉴에서 내보낼 수 있어요.
          </small>
        )}
        {backedUp === false && (
          <div role="alert">
            원본을 별도 보관할 수 없어 자동 저장을 중단했어요. 현재 창을 닫으면 변경 내용이
            사라져요.{' '}
            <Button onClick={() => setBackedUp(preserveOriginal(source))}>보관 다시 시도</Button>
          </div>
        )}
        <div className="row wrap">
          <Button variant="secondary" onClick={() => exportOriginal(source)}>
            원본 내보내기
          </Button>
          <Button variant="primary" disabled={unresolved || backedUp === undefined} onClick={apply}>
            {backedUp === false ? '저장 없이 열기' : '작업공간 열기'}
          </Button>
        </div>
      </FormStack>
    </main>
  )
}
