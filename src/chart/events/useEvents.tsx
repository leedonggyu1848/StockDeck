import type { StockData } from '../../market/useData.ts'
import { useMemo, useState } from 'react'
import type { Bar } from '../../market/series.ts'
import type { ChartState } from '../model.ts'
import { eventsFor, type ChartEvent } from './events.ts'
import { enable, type Events, type Memo } from './model.ts'
import { EventDialog, MemoDialog } from './EventViews.tsx'
import type { Fill } from '../analysis/backtest.ts'

export function useEvents(
  state: ChartState,
  bars: readonly Bar[],
  data: StockData,
  update: (v: ChartState) => void,
  jump: (time: number) => void,
) {
  const {
    stock,
    interval,
    events,
    display: { adjusted, unified },
  } = state
  const [active, set] = useState<'filter' | readonly ChartEvent[] | null>(null)
  const [note, edit] = useState<Memo | null>(null)
  const filings = data.profile.data
  const reports = data.financials.data
  const archive = data.filings.data
  const interim = data.quarters.data
  const items = useMemo(
    () => eventsFor(stock, bars, interval, { adjusted, unified }, events),
    [stock, bars, interval, adjusted, unified, events, filings, reports, archive, interim],
  )
  const visible = useMemo(
    () => items.filter((item) => events.visible.includes(item.kind)),
    [items, events.visible],
  )
  function change(v: Events) {
    update({ ...state, events: v })
  }
  function create(start: number, end = start) {
    edit({ id: crypto.randomUUID(), code: stock.code, interval, time: start, end, text: '' })
  }
  function mark(fills: Fill[]) {
    change({
      ...enable(events, '매수', '매도'),
      trades: { code: stock.code, interval, adjusted, unified, fills },
    })
  }
  const dialogs = (
    <>
      {active && (
        <EventDialog
          items={active === 'filter' ? visible : active}
          data={active === 'filter' ? data : undefined}
          filter={active === 'filter'}
          close={() => set(null)}
          events={events}
          change={change}
          edit={(memo) => {
            set(null)
            edit(memo)
          }}
          jump={(time) => {
            jump(time)
            set(null)
          }}
        />
      )}
      {note && (
        <MemoDialog
          memo={note}
          close={() => edit(null)}
          save={(memo) => {
            change({
              ...enable(events, '노트'),
              memos: [...events.memos.filter((n) => n.id !== memo.id), memo],
            })
            edit(null)
          }}
        />
      )}
    </>
  )
  return { items, visible, dialogs, create, mark, show: set }
}
