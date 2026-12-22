import { useResourceVersion, type StockData } from '../../market/useData.ts'
import { filingArchives } from '../../market/data.ts'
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
  const [active, setActive] = useState<'filter' | readonly ChartEvent[] | null>(null)
  const [note, setNote] = useState<Memo | null>(null)
  const filings = data.profile.data
  const reports = data.financials.data
  const archive = data.filings.data
  const interim = data.quarters.data
  const first = bars[0]?.time
  const last = bars.at(-1)
  const through = last?.endTime ?? last?.time
  const years = useMemo(
    () =>
      stock.quote && first != null && through != null
        ? filingArchives(stock.code, first, through)
        : [],
    [stock, first, through],
  )
  const sources = useMemo(() => years.map(({ source }) => source), [years])
  const version = useResourceVersion(sources)
  const items = useMemo(
    () =>
      eventsFor(
        stock,
        bars,
        interval,
        { adjusted, unified },
        events,
        sources.flatMap((s) => s.read().data?.data ?? []),
      ),
    // eventsFor가 공시·실적 캐시를 직접 읽는다. 과거 공시는 리소스 버전으로 변경을 감지한다.
    // oxlint-disable-next-line react/exhaustive-deps
    [
      stock,
      bars,
      interval,
      adjusted,
      unified,
      events,
      filings,
      reports,
      archive,
      interim,
      sources,
      version,
    ],
  )
  const visible = useMemo(
    () => items.filter((item) => events.visible.includes(item.kind)),
    [items, events.visible],
  )
  function change(v: Events) {
    update({ ...state, events: v })
  }
  function create(start: number, end = start) {
    setNote({ id: crypto.randomUUID(), code: stock.code, interval, time: start, end, text: '' })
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
          archives={years}
          through={through}
          close={() => setActive(null)}
          events={events}
          change={change}
          edit={(memo) => {
            setActive(null)
            setNote(memo)
          }}
          jump={(time) => {
            jump(time)
            setActive(null)
          }}
        />
      )}
      {note && (
        <MemoDialog
          memo={note}
          close={() => setNote(null)}
          save={(memo) => {
            change({
              ...enable(events, '노트'),
              memos: [...events.memos.filter((n) => n.id !== memo.id), memo],
            })
            setNote(null)
          }}
        />
      )}
    </>
  )
  return { items, visible, dialogs, create, mark, show: setActive }
}
