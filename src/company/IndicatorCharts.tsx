import { indicatorColors as colors } from '../ui/tokens/series.ts'
import { Button, Table } from '@/ui'
import { memo, useState, useMemo } from 'react'
import { day, eok, number, tone } from '../market/format.ts'
import { metrics, changeAt, type Key, type Point } from './indicators.ts'

type Cursor = { i: number; hover: (n: number) => void; pin: (n: number) => void }
type ChartProps = { rows: Point[]; fields: Key[]; cursor: Cursor }
export const position = (i: number, last: number) => (last ? (100 * i) / last : 50)
const decimal = new Intl.NumberFormat('ko-KR', { maximumFractionDigits: 2 })
function format(value: number | null | undefined, unit: string) {
  if (value == null) return '—'
  if (unit === '억' && Math.abs(value) >= 10000) return eok(value)
  return (unit === '주' ? number(value) : decimal.format(value)) + unit
}
function bounds(values: number[]) {
  const sorted = values.toSorted((a, b) => a - b)
  const middle = Math.floor(sorted.length / 2)
  return {
    min: sorted[0] ?? 0,
    max: sorted.at(-1) ?? 0,
    median: sorted.length
      ? (sorted[middle]! + sorted[Math.floor((sorted.length - 1) / 2)]!) / 2
      : 0,
    sorted,
  }
}
function coordinates(value: number, min: number, max: number) {
  return min === max ? 50 : 94 - (88 * (value - min)) / (max - min)
}
const Lines = memo(function Lines({
  rows,
  fields,
  min,
  max,
  median,
}: {
  rows: Point[]
  fields: Key[]
  min: number
  max: number
  median?: number
}) {
  const y = (v: number) => coordinates(v, min, max)
  return (
    <svg viewBox="0 0 1000 100" preserveAspectRatio="none" aria-hidden="true">
      {median != null && (
        <path
          stroke="var(--muted)"
          opacity=".5"
          strokeDasharray="3 4"
          d={'M0 ' + y(median) + 'h1000'}
        />
      )}
      {min < 0 && max > 0 && <path stroke="var(--muted)" d={'M0 ' + y(0) + 'h1000'} />}
      {fields.map((k, j) => {
        let path = '',
          connected = false
        rows.forEach((r, i) => {
          const v = r.values[k]
          if (v == null) {
            connected = false
            return
          }
          path +=
            (connected ? 'L' : 'M') +
            (10 * position(i, rows.length - 1)).toFixed(2) +
            ' ' +
            y(v).toFixed(2)
          if (!connected && rows[i + 1]?.values[k] == null) path += 'h0.1'
          connected = true
        })
        return (
          <path
            key={k}
            d={path}
            stroke={colors[j % colors.length]}
            strokeWidth="1.7"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        )
      })}
    </svg>
  )
})
function Plot({
  rows,
  fields,
  cursor,
  min,
  max,
  median,
}: ChartProps & { min: number; max: number; median?: number }) {
  const last = rows.length - 1
  const left = position(cursor.i, last) + '%'
  function at(el: HTMLElement, x: number) {
    const rect = el.getBoundingClientRect()
    return Math.max(0, Math.min(last, Math.round((last * (x - rect.left)) / rect.width)))
  }
  return (
    <div
      className="ind-plot"
      role="slider"
      tabIndex={0}
      aria-label={fields.map((k) => metrics[k][0]).join(', ') + ' 거래일'}
      aria-valuemin={0}
      aria-valuemax={last}
      aria-valuenow={Math.max(0, cursor.i)}
      aria-valuetext={cursor.i < 0 ? '기간 밖' : day(rows[cursor.i]!.time)}
      onKeyDown={(e) => {
        const current = Math.max(0, cursor.i)
        switch (e.key) {
          case 'Home':
            cursor.pin(0)
            break
          case 'End':
            cursor.pin(last)
            break
          case 'ArrowLeft':
          case 'ArrowDown':
            cursor.pin(Math.max(0, current - 1))
            break
          case 'ArrowRight':
          case 'ArrowUp':
            cursor.pin(Math.min(last, current + 1))
            break
          default:
            return
        }
        e.preventDefault()
      }}
      onPointerMove={(e) => cursor.hover(at(e.currentTarget, e.clientX))}
      onPointerLeave={() => cursor.hover(-1)}
      onClick={(e) => cursor.pin(at(e.currentTarget, e.clientX))}
    >
      <Lines rows={rows} fields={fields} min={min} max={max} median={median} />
      {cursor.i >= 0 && <i style={{ left }} />}
      {fields.map((k, j) => {
        const v = rows[cursor.i]?.values[k]
        return v == null ? null : (
          <b
            key={k}
            style={{
              left,
              top: coordinates(v, min, max) + '%',
              background: colors[j % colors.length],
            }}
          />
        )
      })}
    </div>
  )
}
export function Metric({
  field,
  rows,
  cursor,
  unit,
  empty,
}: {
  field: Key
  rows: Point[]
  cursor: Cursor
  unit: string
  empty: string
}) {
  const [expanded, setExpanded] = useState(false)
  const fields = useMemo(() => [field], [field])
  const stats = useMemo(() => bounds(rows.flatMap((r) => r.values[field] ?? [])), [field, rows])
  const row = rows[cursor.i],
    v = row?.values[field]
  const change = changeAt(row, field)
  const suffix = unit === '%' ? '%p' : unit === '배' || unit === '위' ? unit : '%'
  const rank =
    !expanded || v == null
      ? null
      : Math.round((100 * stats.sorted.filter((n) => n <= v).length) / stats.sorted.length)
  return (
    <div className="ind-metric">
      <div className="ind-grid">
        <Button aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
          {metrics[field][0]}
          <strong>{format(v, unit)}</strong>
        </Button>
        {stats.sorted.length ? (
          <Plot rows={rows} fields={fields} cursor={cursor} {...stats} />
        ) : (
          <small>{empty}</small>
        )}
        <span className={tone(change ?? 0)}>
          {change != null && change > 0 ? '+' : ''}
          {format(change, suffix)}
        </span>
      </div>
      {expanded && (
        <div className="ind-stats">
          {stats.sorted.length ? (
            <>
              <span>최저 {format(stats.min, unit)}</span>
              <span>중앙값 {format(stats.median, unit)}</span>
              <span>최고 {format(stats.max, unit)}</span>
              {rank != null && <span>현재 값 이하 {rank}%</span>}
            </>
          ) : empty === '선택 기간 미제공' ? (
            '선택 기간에 제공된 자료가 없습니다. 다른 기간을 선택해 보세요.'
          ) : (
            empty
          )}
        </div>
      )}
    </div>
  )
}
export function Combined({ rows, fields, cursor, indexed }: ChartProps & { indexed: boolean }) {
  const stats = useMemo(
    () => bounds(rows.flatMap((r) => fields.flatMap((k) => r.values[k] ?? []))),
    [rows, fields],
  )
  return (
    <div className="ind-combined">
      <div className="ind-caption">
        <span>최저 {format(stats.min, '')}</span>
        <span>최고 {format(stats.max, '')}</span>
      </div>
      <Plot rows={rows} fields={fields} cursor={cursor} {...stats} median={indexed ? 100 : 0} />
      <div className="ind-stats">
        {fields.map((k, i) => (
          <span key={k} style={{ color: colors[i % colors.length] }}>
            {metrics[k][0]}{' '}
            {format(
              rows[cursor.i]?.values[k],
              indexed
                ? ''
                : metrics[k][1] === '%'
                  ? '%p'
                  : metrics[k][1] === '배' || metrics[k][1] === '위'
                    ? metrics[k][1]
                    : '%',
            )}
          </span>
        ))}
      </div>
    </div>
  )
}
export function Heat({
  rows,
  fields,
  cursor,
  unit,
  emptyReason,
}: ChartProps & { unit: (k: Key) => string; emptyReason: (k: Key) => string }) {
  const ends = useMemo(() => {
    const columns = new Map<number, number>()
    rows.forEach((r, i) => {
      const d = new Date(r.time)
      columns.set(d.getUTCFullYear() * 4 + Math.floor(d.getUTCMonth() / 3), i)
    })
    const indices = [...columns.values()]
    if (cursor.i >= 0 && !indices.includes(cursor.i)) indices.push(cursor.i)
    return indices.sort((a, b) => b - a)
  }, [rows, cursor.i])
  return (
    <div className="ind-table">
      <Table>
        <thead>
          <tr>
            <th>분기 말·선택일</th>
            {ends.map((i) => (
              <th key={i}>
                <Button aria-pressed={cursor.i === i} onClick={() => cursor.pin(i)}>
                  {day(rows[i]!.time).slice(2)}
                </Button>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {fields.map((k) => {
            const values = ends.map((i) => rows[i]!.values[k])
            const { min, max } = bounds(values.flatMap((v) => v ?? []))
            return (
              <tr key={k}>
                <th>
                  {metrics[k][0]} ({unit(k)})
                  {values.every((v) => v == null) && !rows.some((r) => r.values[k] != null) && (
                    <small>{emptyReason(k)}</small>
                  )}
                </th>
                {values.map((v, j) => (
                  <td
                    key={j}
                    style={{
                      background:
                        v == null
                          ? ''
                          : 'color-mix(in srgb, var(--accent) ' +
                            (max === min ? 10 : 4 + (26 * (v - min)) / (max - min)) +
                            '%,transparent)',
                    }}
                  >
                    {v == null ? '—' : decimal.format(v)}
                  </td>
                ))}
              </tr>
            )
          })}
        </tbody>
      </Table>
    </div>
  )
}
