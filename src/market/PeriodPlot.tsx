import { useMemo, type PointerEvent } from 'react'
import { Slider } from '@/ui'
import { day, percent } from './format.ts'
import { valueAxis } from './valueAxis.ts'
import './period.css'

type PlotLine = {
  id: string
  label: string
  color: string
  dashed?: boolean
  values: number[]
}

export const displayRate = (value: number, gap: boolean) => percent(value) + (gap ? 'p' : '')

type Props = {
  times: number[]
  lines: PlotLine[]
  markers?: readonly number[]
  active?: string
  title: string
  gap: boolean
  index: number
  pinned: boolean
  select: (index: number | null, pinned: boolean) => void
}

export function PeriodPlot({
  title,
  times,
  lines,
  markers,
  active,
  gap,
  index,
  pinned,
  select,
}: Props) {
  const end = times.length - 1
  const { axis, paths } = useMemo(() => {
    const axis = valueAxis(lines.flatMap((r) => r.values))
    const paths = lines.map(({ id, dashed, color, values }) => ({
      id,
      dashed,
      color,
      points: values
        .map((value, i) => ((100 * i) / end).toFixed(3) + ',' + axis.y(value).toFixed(3))
        .join(' '),
    }))
    return { axis, paths }
  }, [lines, end])
  const order = (id: string) => (id === active ? 1 : 0)
  const cursor = (100 * index) / end + '%'
  const choose = (e: PointerEvent<HTMLInputElement>, lock: boolean) => {
    const rect = e.currentTarget.getBoundingClientRect()
    const i = Math.round((end * (e.clientX - rect.left)) / rect.width)
    select(Math.max(0, Math.min(end, i)), lock)
  }
  return (
    <div className="period-plot">
      <div className="period-graph">
        {axis.ticks.map((v) => (
          <span
            aria-hidden="true"
            key={v}
            className={v === 0 ? 'period-tick zero' : 'period-tick'}
            style={{ top: axis.y(v) + '%' }}
          >
            <span>
              {v}
              {gap ? '%p' : '%'}
            </span>
          </span>
        ))}
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
          {markers?.map((i) => (
            <line
              key={i}
              x1={(100 * i) / end}
              x2={(100 * i) / end}
              y1="0"
              y2="100"
              stroke="var(--gold)"
              strokeDasharray="4 3"
              vectorEffect="non-scaling-stroke"
              strokeWidth={2.5}
            />
          ))}
          {paths
            .toSorted((a, b) => order(a.id) - order(b.id))
            .map(({ id, dashed, color, points }) => (
              <polyline
                key={id}
                stroke={color}
                strokeDasharray={dashed ? '5 3' : undefined}
                points={points}
                fill="none"
                strokeLinejoin="round"
                strokeLinecap="round"
                vectorEffect="non-scaling-stroke"
                strokeWidth={id === active ? 2.65 : 1.9}
                opacity={id === active ? 1 : 0.82}
              />
            ))}
        </svg>
        <i aria-hidden="true" className="period-guide" style={{ left: cursor }}>
          {lines.map(({ id, color, values }) => (
            <i
              key={id}
              className={id === active ? 'selected' : ''}
              style={{ top: axis.y(values[index]!) + '%', backgroundColor: color }}
            />
          ))}
        </i>
        <Slider
          min={0}
          max={end}
          value={index}
          aria-label={title}
          aria-valuetext={[
            day(times[index]!),
            ...lines.map(({ label, values }) => label + ' ' + displayRate(values[index]!, gap)),
          ].join(' · ')}
          onPointerMove={(e) => {
            if (e.currentTarget.hasPointerCapture(e.pointerId)) choose(e, true)
            else if (!pinned && e.pointerType === 'mouse' && !e.buttons) choose(e, false)
          }}
          onPointerLeave={() => {
            if (!pinned) select(null, false)
          }}
          onPointerDown={(e) => {
            if (e.button !== 0) return
            e.preventDefault()
            e.currentTarget.focus({ preventScroll: true })
            e.currentTarget.setPointerCapture(e.pointerId)
            choose(e, true)
          }}
          onChange={(e) => select(Number(e.target.value), true)}
        />
      </div>
      <div className="period-axis" aria-hidden="true">
        <span>{day(times[0]!)}</span>
        {end > 1 && <span>{day(times[Math.round(end / 2)]!).slice(5)}</span>}
        <span>{day(times[end]!)}</span>
      </div>
    </div>
  )
}
