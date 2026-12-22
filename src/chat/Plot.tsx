import { reportColor as color, reportTypography } from '../ui/tokens/series.ts'
import { useRef, useState } from 'react'
import { Slider, Button, IconButton, download } from '@/ui'
import type { Plot } from './protocol.ts'
import { png } from './export.ts'
import { CellText } from './EvidenceView.tsx'
import { withoutCitations } from './review.ts'

const number = new Intl.NumberFormat('ko-KR', { maximumFractionDigits: 4 })
const axis = new Intl.NumberFormat('ko-KR', { notation: 'compact', maximumFractionDigits: 2 })

function pieSlices(data: readonly (number | null)[], sum: number) {
  let offset = 0
  return data.map((value) => {
    const width = sum ? (100 * (value ?? 0)) / sum : 0
    const start = offset
    offset += width
    return { width, start }
  })
}

function Pie({ plot, index, select }: { plot: Plot; index: number; select: (i: number) => void }) {
  const data = plot.series[0]!.values
  const sum = data.reduce<number>((v, n) => v + (n ?? 0), 0)
  const slices = pieSlices(data, sum)
  return (
    <>
      {slices.map(({ width, start }, i) => {
        return (
          width > 0 && (
            <circle
              key={i}
              cx={250}
              cy={105}
              r={78}
              fill="none"
              stroke={color(i)}
              strokeWidth={i === index ? 32 : 24}
              pathLength="100"
              transform="rotate(-90 250 105)"
              strokeDasharray={width + ' ' + (100 - width)}
              strokeDashoffset={-start}
              onPointerEnter={() => select(i)}
              onClick={() => select(i)}
            />
          )
        )
      })}
      <text
        x={250}
        y={103}
        textAnchor="middle"
        fontSize={reportTypography.pieValue}
        fontWeight={reportTypography.weight}
      >
        {((100 * (data[index] ?? 0)) / sum).toFixed(1)}%
      </text>
      <text x={250} y={126} textAnchor="middle">
        {plot.labels[index]?.slice(0, 9)}
      </text>
    </>
  )
}

function Axis({ plot, index }: { plot: Plot; index: number }) {
  const { labels, series, kind } = plot
  const values = series.flatMap((s) => s.values.filter((v) => v !== null))
  const bar = kind === 'bar'
  if (bar) values.push(0)
  const low = Math.min(...values),
    high = Math.max(...values)
  const padding = low === high ? Math.max(1, Math.abs(low) * 0.05) : 0
  const min = low - padding,
    max = high + padding
  const width = 408,
    height = 157,
    left = 76
  const slot = width / labels.length
  const x = (i: number) =>
    left + (bar || labels.length === 1 ? (i + 0.5) * slot : (i * width) / (labels.length - 1))
  const y = (n: number) => 14 + (height * (max - n)) / (max - min)
  const short = labels.map((label) => (label.length <= 9 ? label : label.slice(0, 8) + '…'))
  const fits =
    labels.length <= 6 && short.every((label) => label.length * reportTypography.axis + 8 <= slot)
  const ticks = fits
    ? labels.map((_, i) => i)
    : [...new Set([0, Math.floor((labels.length - 1) / 2), labels.length - 1])]
  return (
    <>
      {[0, 1, 2, 3, 4].map((t) => {
        const value = min + ((max - min) * t) / 4
        return (
          <g key={t}>
            <text x={left - 8} y={y(value) + 5} textAnchor="end">
              {axis.format(value)}
            </text>
            <line
              x1={left}
              x2={left + width}
              y1={y(value)}
              y2={y(value)}
              stroke="currentColor"
              opacity=".14"
            />
          </g>
        )
      })}
      {bar && (
        <line x1={left} x2={left + width} y1={y(0)} y2={y(0)} stroke="currentColor" opacity=".4" />
      )}
      <line
        x1={x(index)}
        x2={x(index)}
        y1={10}
        y2={176}
        stroke="currentColor"
        strokeDasharray="3 4"
        opacity=".55"
      />
      {series.map(({ values }, j) => {
        const d = values
          .map((v, i) =>
            v === null ? '' : (values[i - 1] == null ? 'M' : 'L') + x(i) + ' ' + y(v),
          )
          .join(' ')
        const w = (slot * 0.8) / series.length
        return (
          <g key={j} fill={color(j)}>
            {!bar && (
              <path d={d} fill="none" stroke={color(j)} strokeWidth={2.6} strokeLinejoin="round" />
            )}
            {values.map((v, i) =>
              v === null ? null : bar ? (
                <rect
                  key={i}
                  x={x(i) - slot * 0.4 + w * j}
                  y={Math.min(y(v), y(0))}
                  height={Math.abs(y(v) - y(0))}
                  width={w * 0.95}
                  opacity={i === index ? 1 : 0.76}
                />
              ) : (
                (i === index ||
                  values.length < 16 ||
                  (values[i - 1] == null && values[i + 1] == null)) && (
                  <circle key={i} cx={x(i)} cy={y(v)} r={i === index ? 5 : 3} />
                )
              ),
            )}
          </g>
        )
      })}
      {ticks.map((i) => (
        <text
          key={i}
          x={x(i)}
          y={199}
          textAnchor={
            (bar && fits) || labels.length === 1
              ? 'middle'
              : !i
                ? 'start'
                : i === labels.length - 1
                  ? 'end'
                  : 'middle'
          }
        >
          {short[i]}
        </text>
      ))}
    </>
  )
}

export function PlotView({ plot, showTable }: { plot: Plot; showTable: () => void }) {
  const svg = useRef<SVGSVGElement>(null)
  const [index, setIndex] = useState(plot.kind === 'pie' ? 0 : plot.labels.length - 1)
  const [error, setError] = useState(false)
  const pie = plot.kind === 'pie'
  const legend = pie ? plot.labels : plot.series.map((s) => s.name)
  const save = async () => {
    if (!svg.current) return
    try {
      download(
        await png(
          svg.current,
          plot,
          legend.map((_, i) => color(i)),
        ),
        'stockdeck-plot.png',
      )
    } catch {
      setError(true)
    }
  }
  return (
    <div className="ai-data ai-plot">
      <div className="row ai-caption">
        <strong>
          <CellText text={plot.title} />
        </strong>
        <small>{plot.unit}</small>
        <Button className="push" onClick={showTable}>
          표
        </Button>
        <IconButton label="그래프 PNG 저장" icon="camera" size={15} onClick={() => void save()} />
      </div>
      <svg
        ref={svg}
        viewBox="0 0 500 210"
        role="img"
        aria-label={withoutCitations(plot.title)}
        fill="currentColor"
        fontFamily={reportTypography.family}
        fontSize={reportTypography.axis}
        onPointerMove={(e) => {
          if (pie) return
          const box = e.currentTarget.getBoundingClientRect()
          const x = (((e.clientX - box.left) / box.width) * 500 - 76) / 408
          const i =
            plot.kind === 'bar'
              ? Math.floor(x * plot.labels.length)
              : Math.round(x * (plot.labels.length - 1))
          setIndex(Math.min(plot.labels.length - 1, Math.max(0, i)))
        }}
      >
        {pie ? (
          <Pie plot={plot} index={index} select={setIndex} />
        ) : (
          <Axis plot={plot} index={index} />
        )}
      </svg>
      <div className="row ai-scrub">
        <strong>{plot.labels[index]}</strong>
        {plot.labels.length > 1 && (
          <Slider
            aria-label={withoutCitations(plot.title) + ' 항목'}
            min={0}
            max={plot.labels.length - 1}
            value={index}
            aria-valuetext={plot.labels[index]}
            onChange={(e) => setIndex(Number(e.target.value))}
          />
        )}
      </div>
      <div className="ai-keys">
        {legend.map((label, i) => {
          const value = pie ? plot.series[0]!.values[i] : plot.series[i]!.values[index]
          const item = (
            <>
              <i style={{ background: color(i) }} />
              {label} <b>{value == null ? '—' : number.format(value) + plot.unit}</b>
            </>
          )
          return pie ? (
            <Button key={i} aria-pressed={index === i} onClick={() => setIndex(i)}>
              {item}
            </Button>
          ) : (
            <span key={i}>{item}</span>
          )
        })}
      </div>
      {error && <small role="alert">이미지를 저장하지 못했어요.</small>}
    </div>
  )
}
