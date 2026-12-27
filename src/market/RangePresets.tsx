import { useRef } from 'react'
import { Presets } from '@/ui'
import { rangeText, restoreRanges, type NumericRange } from './numericFilters.ts'

const samples: NumericRange[][] = [
  [
    { field: '거래대금', min: 100, max: null, exclusive: false },
    { field: '당일 등락률', min: 0, max: null, exclusive: false },
    { field: '거래량 배수', min: 2, max: null, exclusive: false },
  ],
  [
    { field: '시가총액', min: 10000, max: null, exclusive: false },
    { field: '당일 등락률', min: -1, max: 1, exclusive: false },
  ],
  [
    { field: '20일 등락률', min: 0, max: null, exclusive: false },
    { field: '5일 등락률', min: null, max: 0, exclusive: true },
  ],
]
const examples = samples.map((data) => ({ name: data.map(rangeText).join(' · '), data }))
function decode(value: unknown) {
  const result = restoreRanges(value)
  return result?.length ? result : null
}
type Props = {
  ranges: NumericRange[]
  invalid: boolean
  load: (next: NumericRange[]) => void
}
export function RangePresets({ ranges, invalid, load }: Props) {
  const details = useRef<HTMLDetailsElement>(null)
  const disabled = invalid || ranges.length === 0
  function select(next: NumericRange[]) {
    load(next)
    const el = details.current
    if (!el) return
    el.open = false
    el.querySelector('summary')?.focus()
  }
  return (
    <details className="range-presets" ref={details}>
      <summary>조건 예시 · 저장 · 불러오기</summary>
      <small>
        수치 조건만 이 브라우저에 저장해요. 불러오면 지금 고른 시장과 기준일, 검색 범위에서 다시
        계산해요.
      </small>
      {disabled && (
        <small>
          {invalid
            ? '잘못된 값을 고치면 저장할 수 있어요.'
            : '아래 예시를 고르거나 범위를 직접 입력한 뒤 저장하세요.'}
        </small>
      )}
      <Presets
        storageKey="market.ranges"
        current={ranges}
        decode={decode}
        label="수치 조건"
        defaults={examples}
        apply={select}
        saveDisabled={disabled}
      />
    </details>
  )
}
