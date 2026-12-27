import { useLayoutEffect, useRef, type KeyboardEvent } from 'react'
import { Button, Segmented, Table } from '@/ui'
import { receiptUrl } from '../market/api.ts'
import { day, tone } from '../market/format.ts'
import { calendarTint } from '../market/CalendarGrid.tsx'
import { reportLabel, type Report } from './earningsComparison.ts'
import {
  measures,
  reportLabels,
  reportMatrix,
  reportValue,
  type ReportCell,
  type ReportMetric,
} from './reportMatrix.ts'
import { useVisitState } from './visits.tsx'
import './reportGrid.css'

type Props = {
  rows: Report[]
  current: Report
  metric: ReportMetric
  select: (report: Report, metric: ReportMetric) => void
  rolling: boolean
}

const scope = (r: Report) => (r.consolidated ? '연결' : '별도')
const views = ['실적', '전년 대비'] as const

function Selected({ cell, rolling }: { cell: ReportCell; rolling: boolean }) {
  const { report, metric, previous, change, reason } = cell
  function link(row: Report) {
    return (
      <a
        href={receiptUrl(row.receipt)}
        target="_blank"
        rel="noopener noreferrer"
        title={day(row.time) + ' 기준 · 원문 열기'}
      >
        {reportLabel(row)}
        {rolling && '까지'} · {scope(row)} ↗
      </a>
    )
  }
  return (
    <section aria-live="polite" aria-label="선택 실적" className="report-selected">
      <div className="row wrap">
        <b>{reportLabels[metric]}</b>
        {link(report)}
        <strong>{reportValue(metric, cell.value, true)}</strong>
        <small className="push">공개 기준 {day(report.time)}</small>
      </div>
      <div className="row wrap">
        <span>{report.quarter ? '전년 동기' : '전년'}</span>
        {previous && link(previous)}
        {previous && <b>{reportValue(metric, previous[metric], true)}</b>}
        {change ? <b className={tone(change.diff)}>{change.label}</b> : <small>{reason}</small>}
        {rolling && <small>마지막 분기 보고서로 연결해요.</small>}
      </div>
    </section>
  )
}

export function ReportGrid({ rows, current, metric, select, rolling }: Props) {
  const [view, setView] = useVisitState('reportView', '실적')
  const delta = view === '전년 대비'
  const matrix = reportMatrix(rows, metric, current.consolidated)
  const active = matrix.slots.find((c) => c.report === current && c.metric === metric)
  const grid = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const table = grid.current
    const button = table?.querySelector<HTMLElement>('button[aria-pressed=true]')
    if (!table || !button) return
    // 처음에는 부모 dialog가 아직 닫혀 있어 크기가 0이다.
    const reveal = () => {
      const box = table.getBoundingClientRect()
      const cell = button.getBoundingClientRect()
      const header = table.querySelector('thead')?.clientHeight ?? 0
      if (cell.top < box.top + header) table.scrollTop += cell.top - box.top - header
      else if (cell.bottom > box.bottom) table.scrollTop += cell.bottom - box.bottom
    }
    reveal()
    const observer = new ResizeObserver(reveal)
    observer.observe(table)
    return () => observer.disconnect()
  }, [current, metric, view])
  function move(e: KeyboardEvent<HTMLButtonElement>, cell: ReportCell, i: number, j: number) {
    let next: ReportCell | null | undefined
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      next = matrix.slots[matrix.slots.indexOf(cell) + (e.key === 'ArrowLeft' ? -1 : 1)]
    } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      const step = e.key === 'ArrowUp' ? -1 : 1
      for (let k = i + step; matrix.rows[k]; k += step) {
        next = matrix.rows[k]?.cells[j]
        if (next) break
      }
    } else if (e.key === 'Home' || e.key === 'End') {
      const axis = e.key === 'Home' ? matrix.rows : matrix.rows.toReversed()
      next = axis.find((row) => row.cells[j])?.cells[j]
    } else return
    e.preventDefault()
    if (!next) return
    select(next.report, next.metric)
    requestAnimationFrame(() =>
      grid.current
        ?.querySelector<HTMLButtonElement>('button[aria-pressed=true]')
        ?.focus({ preventScroll: true }),
    )
  }
  function render(cell: ReportCell, i: number, j: number) {
    const { report, metric: key, value, change, reason } = cell
    const selected = cell === active
    const label =
      reportLabel(report) +
      ' · ' +
      scope(report) +
      ' · ' +
      reportLabels[key] +
      ' ' +
      reportValue(key, value, true) +
      ' · 전년 대비 ' +
      (change?.label ?? reason)
    const maximum = matrix.peaks[key]
    const tint = delta
      ? change?.diff
        ? calendarTint(change.diff > 0 ? 'red' : 'blue', 17)
        : undefined
      : value && maximum && report.consolidated === current.consolidated
        ? calendarTint(value > 0 ? 'accent' : 'blue', (36 * Math.abs(value)) / maximum)
        : undefined
    return (
      <Button
        aria-label={label}
        title={label}
        aria-pressed={selected}
        tabIndex={selected ? 0 : -1}
        style={tint}
        onClick={() => select(report, key)}
        onKeyDown={(e) => move(e, cell, i, j)}
      >
        {delta ? (change?.label ?? '—') : reportValue(key, value)}
        {matrix.mixed && !report.consolidated && <span aria-hidden="true">*</span>}
      </Button>
    )
  }
  return (
    <>
      <div className="row wrap report-tools">
        {matrix.quarterly && (
          <Segmented
            label="실적표 지표"
            options={measures}
            value={metric}
            onChange={(field) => select(current, field)}
            renderLabel={(field) => reportLabels[field]}
          />
        )}
        <Segmented label="실적표 표시" options={views} value={view} onChange={setView} />
        <small className="push">
          {matrix.mixed ? '* 별도 · 나머지 연결' : scope(current) + ' 기준'}
        </small>
      </div>
      {active && <Selected cell={active} rolling={rolling} />}
      <div className="report-rows" ref={grid}>
        <Table aria-label={matrix.quarterly ? '분기별 실적표' : '연도별 실적표'}>
          <thead>
            <tr>
              <th scope="col">연도</th>
              {matrix.columns.map((label) => (
                <th key={label} scope="col">
                  {label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {matrix.rows.map(({ year, cells }, i) => (
              <tr key={year}>
                <th scope="row">{year}</th>
                {cells.map((c, j) => (
                  <td key={j}>{c ? render(c, i, j) : <span>—</span>}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </Table>
      </div>
      <small>
        {delta
          ? '빨강은 증가, 파랑은 감소예요. 영업이익률은 %p 차이로 표시해요. 같은 회계 기준의 전년 동기만 비교해요.'
          : (matrix.mixed ? '선택한 ' + scope(current) + ' 기준만 색으로 비교해요. ' : '') +
            '같은 지표에서 절댓값이 클수록 진해요. 음수는 파랑이에요.'}{' '}
        —는 비교 자료나 공시 값이 없을 때 표시해요.
        {rolling
          ? ' 각 분기까지 연속된 네 분기의 합계예요.'
          : matrix.quarterly
            ? ' 4분기는 연간에서 3분기 누적 실적을 빼요.'
            : ''}
      </small>
    </>
  )
}
