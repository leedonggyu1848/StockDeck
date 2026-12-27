import { useMemo, useState } from 'react'
import { Button, Slider } from '@/ui'
import { dateTime, number, percent, won } from '../../market/format.ts'
import type { Bar, Interval } from '../../market/series.ts'
import { sampleIndices } from '../../ui/sampling.ts'
import type { RangeMarker } from '../model.ts'
import { drawdownPoint, type Drawdowns } from './drawdown.ts'
import './drawdown.css'

type Props = {
  bars: readonly Bar[]
  interval: Interval
  track: Drawdowns
  open: (time: number, kind: RangeMarker) => void
}

function curve({ values, worst }: Drawdowns) {
  if (!worst) return ''
  const n = values.length - 1
  return sampleIndices(values, 600)
    .map((i) => {
      const x = ((600 * i) / n).toFixed(2)
      const y = (5 + (80 * values[i]!) / worst.depth).toFixed(2)
      return (i ? 'L' : 'M') + x + ' ' + y
    })
    .join('')
}

export function DrawdownChart({ bars, interval, track, open }: Props) {
  const path = useMemo(() => curve(track), [track])
  const [index, setIndex] = useState<number | null>(null)
  const { worst, values } = track
  if (!worst)
    return <small>첫 봉의 시가부터 각 봉의 종가까지, 직전 고점 아래로 내려간 적이 없어요.</small>
  const { peak, trough, recovered, depth } = worst
  const current = Math.min(index ?? trough, bars.length)
  const point = drawdownPoint(bars, current)
  const label = dateTime(point.time, interval) + ' ' + point.kind + ' ' + won(point.price)
  const position = (i: number) => (100 * i) / bars.length + '%'
  function marker(i: number, kind: RangeMarker) {
    const { time, price, kind: unit } = drawdownPoint(bars, i)
    const stamp = dateTime(time, interval)
    return (
      <Button
        aria-label={kind + ' ' + stamp + ' ' + unit + ' ' + won(price) + ' 차트로 이동'}
        onClick={() => open(time, kind)}
      >
        <small>{kind} ↗</small>
        <b>{won(price)}</b>
        <small>
          {stamp} {unit}
        </small>
      </Button>
    )
  }
  return (
    <section className="drawdown-chart" aria-label="고점 대비 낙폭 추이">
      <div className="row wrap">
        <b>
          최대 낙폭 <span className="down">{percent(depth)}</span>
        </b>
        <small>
          고점에서 저점까지 {number(trough - peak)}봉 ·{' '}
          {recovered == null
            ? '구간 끝까지 미회복'
            : '저점에서 ' + number(recovered - trough) + '봉 만에 회복'}
        </small>
      </div>
      <div className="drawdown-graph">
        <small aria-hidden="true">
          <span>0%</span>
          <span>{percent(depth)}</span>
        </small>
        <div className="drawdown-plot">
          <svg viewBox="0 0 600 90" preserveAspectRatio="none" aria-hidden="true">
            <path d={path + 'L600 5H0Z'} fill="var(--blue)" opacity=".18" />
            <path
              d={path}
              fill="none"
              stroke="var(--blue)"
              strokeWidth="1.6"
              strokeLinejoin="round"
              vectorEffect="non-scaling-stroke"
            />
          </svg>
          <i
            className="drawdown-zone"
            style={{ left: position(peak), width: position(trough - peak) }}
          />
          <i className="drawdown-cursor" style={{ left: position(current) }}>
            <i style={{ top: 5 + (80 * values[current]!) / depth + 'px' }} />
          </i>
          <Slider
            min={0}
            max={bars.length}
            value={current}
            aria-label="낙폭 확인 시점"
            aria-valuetext={label + ' · 고점 대비 ' + percent(values[current]!)}
            onChange={(e) => setIndex(+e.target.value)}
          />
        </div>
      </div>
      <div className="row wrap">
        <small>
          {label} · 고점 대비 <b>{percent(values[current]!)}</b>
        </small>
        <Button
          size="sm"
          className="push"
          disabled={current === trough}
          onClick={() => setIndex(null)}
        >
          최대 낙폭으로
        </Button>
      </div>
      <div className="drawdown-dates">
        {marker(peak, '낙폭 전 고점')}
        {marker(trough, '최대 낙폭 저점')}
        {recovered != null ? (
          marker(recovered, '이전 고점 회복')
        ) : (
          <div>
            <small>마지막 종가</small>
            <b>{won(bars.at(-1)!.close)}</b>
            <small>고점 대비 {percent(values.at(-1)!)}</small>
          </div>
        )}
      </div>
      <small>첫 시가와 각 봉의 종가로 계산해요. 음영은 최대 낙폭이 발생한 구간이에요.</small>
    </section>
  )
}
