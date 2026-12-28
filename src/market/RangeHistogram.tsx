import type { CSSProperties } from 'react'
import { Button } from '@/ui'
import { number } from './format.ts'
import { movePoint } from '../ui/movePoint.ts'
import { rangeText, type NumericRange } from './numericFilters.ts'
import type { rangeDistribution } from './rangeDistribution.ts'

const lengthStyle = (n: number, peak: number) =>
  ({ '--bar-size': (100 * n) / peak + '%' }) as CSSProperties
const short = (n: number) => (n >= 10000 ? n / 10000 + '만' : numberOrDecimal(n))
const numberOrDecimal = (n: number) => n.toLocaleString('ko-KR', { maximumFractionDigits: 2 })

function Boundary({ range: { min, max } }: { range: NumericRange }) {
  if (min === null)
    return (
      <span>
        {short(max!)} <br />
        미만
      </span>
    )
  if (max === null)
    return (
      <span>
        {short(min)} <br />
        이상
      </span>
    )
  return (
    <span>
      {short(min)} ~ <br />
      {short(max)}
    </span>
  )
}

type Props = {
  bins: ReturnType<typeof rangeDistribution>['bins']
  active: NumericRange | null
  select: (value: NumericRange | null) => void
}

export function RangeHistogram({ bins, active, select }: Props) {
  const peak = Math.max(1, ...bins.map((b) => b.count))
  const selected = bins.findIndex(
    ({ range: b }) =>
      active && b.min === active.min && b.max === active.max && b.exclusive === active.exclusive,
  )
  return (
    <div className="numeric-histogram" role="group" aria-label="수치 조건 분포">
      {bins.map(({ count, selected: matches, range }, i) => {
        const label = rangeText(range) + ' · ' + number(count) + '종목'
        return (
          <Button
            key={i}
            aria-pressed={i === selected}
            aria-label={label}
            tabIndex={i === Math.max(0, selected) ? 0 : -1}
            title={label + (active ? ' · 범위 안 ' + number(matches) + '종목' : '')}
            onClick={() => select(i === selected ? null : range)}
            onKeyDown={(e) => movePoint(e, i, (n) => select(bins[n]!.range), 'list')}
          >
            <b>{number(count)}</b>
            <span className="numeric-bars" aria-hidden="true">
              {count > 0 && <i style={lengthStyle(count, peak)} />}
              {matches > 0 && <i className="numeric-matched" style={lengthStyle(matches, peak)} />}
            </span>
            <Boundary range={range} />
          </Button>
        )
      })}
    </div>
  )
}
