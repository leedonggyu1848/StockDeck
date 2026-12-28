import { lazy, Suspense, useState } from 'react'
import { Button, Dialog } from '@/ui'
import type { DirectionProps } from './DirectionSheet.tsx'

const Sheet = lazy(() =>
  import('./DirectionSheet.tsx').catch(() => ({
    default: () => <p role="alert">이틀 등락 비교를 열지 못했어요. 새로고침 후 다시 시도하세요.</p>,
  })),
)

export function DirectionButton(props: DirectionProps) {
  const [opened, setOpened] = useState<number | null>(null)
  const index = props.context.days.indexOf(props.time)
  const allowed = index >= 0 && index + 1 < props.context.days.length
  return (
    <>
      <Button
        size="sm"
        variant="secondary"
        aria-haspopup="dialog"
        title={allowed ? '직전 거래일과 같은 종목을 비교해요.' : '직전 거래일도 필요해요.'}
        disabled={!allowed}
        onClick={() => setOpened(props.time)}
      >
        이틀 등락 비교
      </Button>
      {opened !== null && (
        <Dialog wide title="이틀 등락 비교" close={() => setOpened(null)}>
          <Suspense fallback={<p role="status">두 거래일을 비교하고 있어요.</p>}>
            <Sheet {...props} time={opened} />
          </Suspense>
        </Dialog>
      )}
    </>
  )
}
