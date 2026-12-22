import { memo, useId, useMemo, useRef, useState } from 'react'
import { Button, Floating, useSize } from '@/ui'
import { styles, type ChartEvent } from '../chart/events/events.ts'
import { receiptUrl } from '../market/api.ts'
import { day } from '../market/format.ts'
import { groupEvents } from './indicatorAnalysis.ts'
import type { Point } from './indicators.ts'

type Item = Pick<ChartEvent, 'index' | 'title' | 'receipt' | 'time'> & {
  kind: ChartEvent['kind'] | '손익'
}
type Props = {
  events: ChartEvent[]
  milestones: Map<number, string>
  rows: Point[]
  pin: (time: number) => void
}
function EventGroup({
  items,
  left,
  rows,
  pin,
}: Pick<Props, 'rows' | 'pin'> & { items: Item[]; left: number }) {
  const anchor = useRef<HTMLButtonElement>(null)
  const id = useId()
  const [mode, setMode] = useState<'preview' | 'open' | null>(null)
  const first = items[0]!
  const count = items.length
  const title =
    items
      .slice(0, 4)
      .map((item) => day(item.time) + ' ' + item.title)
      .join('\n') + (count > 4 ? '\n외 ' + (count - 4) + '건' : '')
  const symbol = first.kind === '손익' ? '손' : styles[first.kind].symbol
  const color = first.kind === '손익' ? 'var(--milestone)' : styles[first.kind].color
  const close = () => setMode(null)
  return (
    <>
      <Button
        ref={anchor}
        style={{ left: left + '%', borderBottomColor: color }}
        title={title}
        aria-label={count === 1 ? title : day(first.time) + '부터 이벤트 ' + count + '건'}
        aria-expanded={mode != null}
        aria-controls={mode ? id : undefined}
        onFocus={(e) => {
          if (mode === null && e.currentTarget.matches(':focus-visible')) setMode('preview')
        }}
        onClick={() => setMode(mode === 'open' ? null : 'open')}
      >
        {count === 1 ? symbol : count}
      </Button>
      {mode && (
        <Floating
          id={id}
          anchor={anchor}
          close={close}
          focus={mode === 'open'}
          className="ind-event-list"
        >
          {items.map((event, j) => {
            const trading = rows[event.index]!.time
            return (
              <div key={j}>
                <Button
                  aria-label={event.title + ' · ' + day(trading) + ' 고정'}
                  onClick={() => {
                    pin(trading)
                    anchor.current?.focus({ preventScroll: true })
                    close()
                  }}
                >
                  <small>
                    {day(event.time)} · {event.kind}
                    {event.time !== trading && ' → ' + day(trading) + ' 거래일'}
                  </small>
                  {event.title}
                </Button>
                {event.receipt && (
                  <a
                    href={receiptUrl(event.receipt)}
                    target="_blank"
                    rel="noreferrer"
                    aria-label={event.title + ' 원문 열기'}
                  >
                    원문 ↗
                  </a>
                )}
              </div>
            )
          })}
        </Floating>
      )}
    </>
  )
}

export const IndicatorEvents = memo(function IndicatorEvents({
  events,
  milestones,
  rows,
  pin,
}: Props) {
  const ref = useRef<HTMLDivElement>(null)
  const { width } = useSize(ref)
  const groups = useMemo(() => {
    const items: Item[] = [...events]
    for (const [index, title] of milestones)
      items.push({ time: rows[index]!.time, index, title, kind: '손익' })
    return groupEvents(items, rows.length - 1, width)
  }, [rows, events, milestones, width])
  return (
    <div className="ind-events" ref={ref} role="group" aria-label="공시·실적·손익 이벤트">
      {groups.map((g) => (
        <EventGroup key={g.left} {...g} rows={rows} pin={pin} />
      ))}
    </div>
  )
})
