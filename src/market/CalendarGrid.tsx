import { useMemo, type CSSProperties, type KeyboardEvent } from 'react'
import { Button, IconButton, Select } from '@/ui'
import { yearlyCalendar, type Month } from './calendarYears.ts'
import { dayMs } from './series.ts'
import './calendar.css'

export const weekdays = ['일', '월', '화', '수', '목', '금', '토']
type Cell = { text: string; label: string; style?: CSSProperties }

export function calendarTint(color: 'red' | 'blue' | 'accent', intensity: number) {
  if (!Number.isFinite(intensity) || intensity <= 0) return
  const amount = Math.min(45, 9 + intensity)
  return {
    backgroundColor: 'color-mix(in srgb, var(--' + color + ') ' + amount + '%, var(--field))',
  }
}

type MonthProps<T extends Month> = {
  months: readonly T[]
  month: T
  select: (value: T) => void
  label: string
}

export function MonthPicker<T extends Month>({ months, month, select, label }: MonthProps<T>) {
  const index = months.indexOf(month)
  return (
    <>
      <IconButton
        icon="forward"
        className="calendar-prev"
        label="이전 월"
        disabled={index <= 0}
        onClick={() => select(months[index - 1]!)}
      />
      <Select
        aria-label={label}
        value={month.key}
        onChange={(e) => select(months.find((m) => m.key === e.target.value)!)}
      >
        {months.toReversed().map((m) => (
          <option key={m.key}>{m.key}</option>
        ))}
      </Select>
      <IconButton
        icon="forward"
        label="다음 월"
        disabled={index >= months.length - 1}
        onClick={() => select(months[index + 1]!)}
      />
    </>
  )
}

// 한 묶음에서 선택한 단추 하나만 탭 순서에 둔다. 좌우는 거래일 순, 위아래는 같은 열이다.
function move<T>(
  event: KeyboardEvent<HTMLButtonElement>,
  items: readonly T[],
  item: T,
  vertical: (step: number) => T | undefined,
  select: (next: T) => void,
) {
  let next: T | undefined
  switch (event.key) {
    case 'ArrowLeft':
      next = items[items.indexOf(item) - 1]
      break
    case 'ArrowRight':
      next = items[items.indexOf(item) + 1]
      break
    case 'ArrowUp':
      next = vertical(-1)
      break
    case 'ArrowDown':
      next = vertical(1)
      break
    case 'Home':
      next = items[0]
      break
    case 'End':
      next = items.at(-1)
      break
    default:
      return
  }
  event.preventDefault()
  if (!next) return
  const parent = event.currentTarget.closest('[role=group]')
  select(next)
  requestAnimationFrame(() =>
    parent?.querySelector<HTMLButtonElement>('[aria-pressed=true]')?.focus(),
  )
}

export function YearGrid<T extends Month>({
  months,
  month,
  select,
  label,
  unit,
  cell,
}: MonthProps<T> & { unit: string; cell: (m: T) => Cell }) {
  const years = useMemo(() => yearlyCalendar(months), [months])
  return (
    <div className="calendar-years" aria-label={label} role="group">
      <div className="calendar-year calendar-months">
        <span>{unit}</span>
        {Array.from({ length: 12 }, (_, i) => (
          <span key={i}>{i + 1}월</span>
        ))}
      </div>
      {years.map(([year, row]) => (
        <div className="calendar-year" key={year}>
          <b>{year}</b>
          {row.map((item, i) => {
            if (!item) return <span key={i} className="calendar-empty" />
            const entry = cell(item)
            const label = item.key + ' ' + entry.label + (item.partial ? ' · 일부 기간' : '')
            return (
              <Button
                key={i}
                tabIndex={item === month ? 0 : -1}
                style={entry.style}
                aria-pressed={item === month}
                title={label}
                aria-label={label}
                onClick={() => select(item)}
                onKeyDown={(event) =>
                  move(
                    event,
                    months,
                    item,
                    (step) => years.find(([y]) => Number(y) === Number(year) - step)?.[1][i],
                    select,
                  )
                }
              >
                <span>{i + 1}월</span>
                <b>
                  {entry.text}
                  {item.partial && '*'}
                </b>
              </Button>
            )
          })}
        </div>
      ))}
    </div>
  )
}

export function MonthGrid<T extends { time: number }>({
  month,
  entry,
  select,
  label,
  cell,
}: {
  month: { start: number; days: readonly T[] }
  entry: T
  select: (value: T) => void
  label: string
  cell: (d: T) => Cell
}) {
  const offset = new Date(month.start).getUTCDay()
  return (
    <div className="calendar-days" role="group" aria-label={label}>
      {weekdays.map((w) => (
        <small key={w}>{w}</small>
      ))}
      {month.days.map((item) => {
        const n = new Date(item.time).getUTCDate()
        const position = offset + n - 1
        const value = cell(item)
        return (
          <Button
            key={item.time}
            tabIndex={item === entry ? 0 : -1}
            aria-pressed={item === entry}
            style={{
              ...value.style,
              gridColumn: (position % 7) + 1,
              gridRow: Math.floor(position / 7) + 2,
            }}
            aria-label={value.label}
            title={value.label}
            onClick={() => select(item)}
            onKeyDown={(event) =>
              move(
                event,
                month.days,
                item,
                (step) => month.days.find((d) => d.time === item.time + step * 7 * dayMs),
                select,
              )
            }
          >
            <span>{n}</span>
            <b>{value.text}</b>
          </Button>
        )
      })}
    </div>
  )
}
