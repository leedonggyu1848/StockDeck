import { useLayoutEffect, useRef, type KeyboardEvent } from 'react'
import { Button, Table } from '@/ui'
import { day } from './format.ts'
import { moveText, moveValue, type MoveTable, type MoveView } from './dailyMoves.ts'

export type CellIndex = { row: number; col: number }
type Props = {
  data: MoveTable
  view: MoveView
  active: CellIndex
  select: (cell: CellIndex) => void
  compact: boolean
}

function cellBackground(n: number) {
  if (!Number.isFinite(n)) return undefined
  if (!n) return 'var(--hover)'
  const tone = n > 0 ? 'var(--red)' : 'var(--blue)'
  const amount = 12 + Math.min(1, Math.abs(n) / 500) * 35
  return 'color-mix(in srgb, ' + tone + ' ' + amount + '%, var(--panel))'
}

function valueLabel(n: number, compact: boolean) {
  if (!Number.isFinite(n)) return '—'
  if (!n) return '0'
  if (compact) return n > 0 ? '▲' : '▼'
  return moveText(n, '')
}

function counts(s: { positive: number; count: number }) {
  return s.count ? s.positive + '/' + s.count : '—'
}

function navigate(
  e: KeyboardEvent<HTMLButtonElement>,
  cell: CellIndex,
  data: MoveTable,
  select: Props['select'],
) {
  let { row, col } = cell
  const last = data.columns.length - 1
  if (e.key === 'ArrowLeft') col--
  else if (e.key === 'ArrowRight') col++
  else if (e.key === 'ArrowUp') row--
  else if (e.key === 'ArrowDown') row++
  else if (e.key === 'Home') col = 0
  else if (e.key === 'End') col = last
  else return
  e.preventDefault()
  if (col < 0 || col > last || row < 0 || row >= data.rows.length) return
  select({ row, col })
  const target = e.currentTarget.closest('tbody')?.querySelectorAll('button')[
    row * (last + 1) + col
  ]
  target?.focus({ preventScroll: true })
}

function HeatRow({ data, view, select, compact, active, index }: Props & { index: number }) {
  const row = data.rows[index]!,
    stock = row.stock
  const gap = view === '시장과 차이'
  return (
    <tr className={index === active.row ? 'selected' : ''}>
      <th scope="row" title={stock.name + ' · ' + stock.code}>
        {stock.name}
      </th>
      {row.cells.map((cell, j) => {
        const date = data.columns[j]!,
          current = active.row === index && active.col === j
        const value = moveValue(cell, view)
        const description =
          cell.reason ||
          '등락률 ' + moveText(cell.rate) + ' · 시장과 차이 ' + moveText(cell.gap, '%p')
        const label = stock.name + ' ' + day(date.time)
        return (
          <td key={date.time} className={active.col === j ? 'chosen' : ''}>
            <Button
              title={label + ' · ' + description}
              aria-label={label}
              aria-description={description}
              aria-pressed={current}
              tabIndex={current ? 0 : -1}
              className={cell.reason || !Number.isFinite(value) ? 'no-value' : ''}
              style={{ backgroundColor: cellBackground(value) }}
              onClick={() => select({ row: index, col: j })}
              onKeyDown={(e) => navigate(e, { row: index, col: j }, data, select)}
            >
              {cell.reason === '미거래'
                ? '미'
                : cell.reason === '등락률 미제공'
                  ? '?'
                  : valueLabel(value, compact)}
            </Button>
          </td>
        )
      })}
      <td title={gap ? '시장 중앙값보다 높은 날 / 비교 가능한 날' : '상승한 날 / 등락률이 있는 날'}>
        {counts(gap ? row.above : row.up)}
      </td>
    </tr>
  )
}

export function MoveGrid(props: Props) {
  const { data, active, view, compact } = props
  const gap = view === '시장과 차이'
  const unit = gap ? '%p' : '%'
  const scroller = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const box = scroller.current
    if (!box) return
    const button = box.querySelector<HTMLButtonElement>('button[aria-pressed="true"]')
    if (!button) return
    const sheet = box.closest<HTMLElement>('.move-sheet')
    const dialog = box.closest('dialog')
    const title = dialog?.querySelector<HTMLElement>('.dialog-heading')
    const readout = sheet?.querySelector<HTMLElement>('.move-readout')
    if (!sheet || !title || !dialog || !readout) return
    const reveal = () => {
      sheet.style.setProperty('--move-top', title.offsetHeight + 'px')
      const { left, right } = box.getBoundingClientRect(),
        bounds = button.getBoundingClientRect()
      const edge = left + (box.querySelector('th')?.clientWidth ?? 0) + 2
      if (active.col === data.columns.length - 1) box.scrollLeft = box.scrollWidth
      else if (bounds.right > right - 2) box.scrollLeft += bounds.right - right + 3
      else if (bounds.left < edge) box.scrollLeft -= edge - bounds.left + 1
      if (document.activeElement !== button) return
      const top = Math.max(
        title.getBoundingClientRect().bottom,
        readout.getBoundingClientRect().bottom,
      )
      const bottom = dialog.getBoundingClientRect().bottom
      if (bounds.top < top + 3) dialog.scrollTop += bounds.top - top - 3
      else if (bounds.bottom > bottom - 3) dialog.scrollTop += bounds.bottom - bottom + 3
    }
    reveal()
    const resize = new ResizeObserver(reveal)
    for (const el of [box, title, readout]) resize.observe(el)
    return () => resize.disconnect()
  }, [active.row, active.col, compact, data])
  return (
    <div className="move-scroll" ref={scroller}>
      <Table
        className="move-matrix"
        aria-label={'종목별 ' + view}
        data-dense={compact}
        style={{ minWidth: (compact ? 28 : 60) * data.columns.length + 134 }}
      >
        <thead>
          <tr>
            <th scope="col">종목 ({unit})</th>
            {data.columns.map((d, j) => (
              <th
                scope="col"
                key={d.time}
                className={j === active.col ? 'chosen' : ''}
                title={day(d.time)}
                aria-label={day(d.time)}
              >
                {compact ? day(d.time).slice(8) : day(d.time).slice(5)}
              </th>
            ))}
            <th scope="col">{gap ? '상회' : '상승'}</th>
          </tr>
        </thead>
        <tbody>
          {data.rows.map(({ stock }, i) => (
            <HeatRow {...props} key={stock.code} index={i} />
          ))}
        </tbody>
        <tfoot>
          <tr>
            <th scope="row">{gap ? '표와 시장 차이' : '표 중앙값'}</th>
            {data.columns.map((d, i) => {
              const v = moveValue(d, view)
              return (
                <td
                  key={d.time}
                  className={i === active.col ? 'chosen' : ''}
                  style={{ backgroundColor: cellBackground(v) }}
                  title={
                    day(d.time) +
                    ' · 표 중앙값 ' +
                    moveText(d.rate) +
                    ' · 시장과 차이 ' +
                    moveText(d.gap, '%p')
                  }
                >
                  {valueLabel(v, compact)}
                </td>
              )
            })}
            <td>{counts(gap ? data.above : data.up)}</td>
          </tr>
          {!gap && (
            <tr>
              <th scope="row">시장 중앙값</th>
              {data.columns.map((d, i) => (
                <td
                  key={d.time}
                  className={i === active.col ? 'chosen' : ''}
                  title={day(d.time) + ' · ' + data.market + ' 중앙값 ' + moveText(d.market.value)}
                  style={{ backgroundColor: cellBackground(d.market.value) }}
                >
                  {valueLabel(d.market.value, compact)}
                </td>
              ))}
              <td>{counts(data.marketUp)}</td>
            </tr>
          )}
        </tfoot>
      </Table>
    </div>
  )
}
