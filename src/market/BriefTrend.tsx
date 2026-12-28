import { compactWon, day } from './format.ts'
import type { Baseline } from './marketBaseline.ts'
import { impactText } from './impactReading.ts'

const pct = (n: number) => (Number.isFinite(n) ? n.toFixed(1) + '%' : '—')

type Props = {
  kind: 'amount' | 'advance'
  value: number
  data: Baseline | null | undefined
  max: number
}

export function BriefTrend({ kind, value, data, max }: Props) {
  const amount = kind === 'amount'
  const label = amount ? '거래대금' : '상승 종목 비율'
  const format = amount ? compactWon : pct
  const diff = amount ? data?.amountDiff : data?.advanceDiff
  const mean = data?.[kind].mean
  const y = (v: number) => 42 - (38 * v) / max
  const line = data?.points
    .map((p, i, all) => [3 + (146 * i) / (all.length - 1), y(p[kind])].join(','))
    .join(' ')
  return (
    <div className={'brief-measure ' + kind}>
      <div>
        <span>{label}</span>
        <strong>{format(value)}</strong>
      </div>
      {data && mean != null ? (
        <>
          <svg
            viewBox="0 0 152 46"
            role="img"
            aria-label={
              label +
              ' ' +
              day(data.previous[0]!.time) +
              '부터 ' +
              day(data.today.time) +
              '까지 · 점선 평균 ' +
              format(mean) +
              ' · 범위 0 ~ ' +
              format(max)
            }
          >
            <line
              x1="2"
              y1={y(mean)}
              x2="149"
              y2={y(mean)}
              stroke="var(--muted)"
              strokeDasharray="3 3"
            />
            <polyline
              points={line}
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinejoin="round"
            />
            <circle cx="149" cy={y(value)} r="3" fill="currentColor" />
          </svg>
          <div>
            <span>평균 {format(mean)}</span>
            <b>{diff == null ? '—' : impactText(diff, amount ? '%' : '%p', 1)}</b>
          </div>
        </>
      ) : (
        <small>직전 20일 비교 자료 부족</small>
      )}
    </div>
  )
}
