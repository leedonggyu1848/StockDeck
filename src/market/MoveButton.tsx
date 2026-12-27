import { lazy, Suspense, useState } from 'react'
import { Button, Dialog } from '@/ui'
import type { MoveProps } from './MoveSheet.tsx'

const MoveSheet = lazy(() =>
  import('./MoveSheet.tsx').catch(() => ({
    default: () => <p role="alert">일별 등락표를 열지 못했어요. 새로고침 후 다시 시도하세요.</p>,
  })),
)

export function MoveButton(props: MoveProps) {
  const [opened, setOpened] = useState(false)
  return (
    <>
      <Button
        icon="grid"
        size="sm"
        variant="secondary"
        aria-haspopup="dialog"
        title="목록 순서대로 10종목씩 하루 등락률과 시장 중앙값을 비교해요."
        disabled={!props.stocks.length}
        onClick={() => setOpened(true)}
      >
        일별 등락표
      </Button>
      {opened && (
        <Dialog title="일별 등락표" wide close={() => setOpened(false)}>
          <Suspense fallback={<small role="status">등락표를 준비하고 있어요.</small>}>
            <MoveSheet
              {...props}
              visit={(time) => {
                setOpened(false)
                props.visit(time)
              }}
            />
          </Suspense>
        </Dialog>
      )}
    </>
  )
}
