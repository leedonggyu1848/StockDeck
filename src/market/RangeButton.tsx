import { lazy, Suspense, useState } from 'react'
import { Button, Dialog } from '@/ui'
import { rangeText } from './numericFilters.ts'
import type { RangeEditorProps } from './RangeEditor.tsx'

const Editor = lazy(() =>
  import('./RangeEditor.tsx').catch(() => ({
    default: () => (
      <p role="alert">수치 조건을 열 수 없어요. 연결을 확인하고 화면을 새로고침하세요.</p>
    ),
  })),
)

export function RangeButton(props: Omit<RangeEditorProps, 'close'> & { compact?: boolean }) {
  const [show, setShow] = useState(false)
  const { options, compact } = props
  const count = options.ranges.length
  const close = () => setShow(false)
  return (
    <>
      <Button
        className="range-trigger"
        aria-label={compact ? '목록 수치 조건 설정' : '수치 조건 설정'}
        aria-haspopup="dialog"
        size="sm"
        title={
          count
            ? options.ranges.map(rangeText).join(' · ')
            : '거래대금과 등락률 등 여러 조건을 함께 적용해요.'
        }
        icon={compact ? undefined : 'sliders'}
        onClick={() => setShow(true)}
      >
        {compact && count ? '조건' : '수치 조건'}
        {count ? ' ' + count : ''}
      </Button>
      {show && (
        <Dialog title="종목 수치 조건" wide close={close}>
          <Suspense fallback={<p role="status">지표를 불러오고 있어요.</p>}>
            <Editor {...props} close={close} />
          </Suspense>
        </Dialog>
      )}
    </>
  )
}
