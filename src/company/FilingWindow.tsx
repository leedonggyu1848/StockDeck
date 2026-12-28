import { useMemo, useState } from 'react'
import { Button, Dialog, Segmented, Table } from '@/ui'
import { receiptUrl, type Filing } from '../market/api.ts'
import { calendarTint } from '../market/CalendarGrid.tsx'
import { currentPeriod, resources } from '../market/data.ts'
import { day, number, percent, tone, won } from '../market/format.ts'
import { Notice } from '../market/Notice.tsx'
import { storedSessions } from '../market/sessions.ts'
import { useResource } from '../market/useData.ts'
import {
  afterBases,
  eventPeriods,
  filingEvents,
  type EventMetric,
  type FilingEvent,
} from './filingPrices.ts'
import { CsvButton } from '../market/CsvButton.tsx'
import { filingPricesCsv } from './filingCsv.ts'
import { FilingDays } from './FilingDays.tsx'
import { useTableCursor } from './useTableCursor.ts'
import { useVisitState } from './visits.tsx'
import './filingWindow.css'

type Props = {
  name: string
  code: string
  filters: string
  filings: Filing[]
  close: () => void
  openChart: (time: number) => void
}

function Receipts({ items }: { items: Filing[] }) {
  const [limit, setLimit] = useState(30)
  const link = (f: Filing) => (
    <a key={f.receipt} href={receiptUrl(f.receipt)} target="_blank" rel="noopener noreferrer">
      <span>
        {f.title} · {f.filer}
      </span>
      <small>{f.receipt} ↗</small>
    </a>
  )
  if (items.length === 1) return link(items[0]!)
  return (
    <details>
      <summary>
        {items[0]!.title} 외 {number(items.length - 1)}건 · 원문 보기
      </summary>
      <div className="filing-links">
        {items.slice(0, limit).map(link)}
        {items.length > limit && (
          <Button size="sm" onClick={() => setLimit((n) => n + 30)}>
            원문 더 보기 · {number(items.length - limit)}건 남음
          </Button>
        )}
      </div>
    </details>
  )
}

function Overview({
  event,
  metric,
  openChart,
}: {
  event: FilingEvent
  metric: EventMetric
  openChart: Props['openChart']
}) {
  const { from, through, rebased, issue, rate } = metric
  return (
    <section aria-label="선택 공시" className="event-selected">
      <div className="row wrap">
        <b>{day(event.time)} 접수</b>
        {event.first && event.first.time !== event.time && (
          <small>첫 거래일 {day(event.first.time)}</small>
        )}
      </div>
      <Receipts key={event.time} items={event.filings} />
      <div className="row wrap" aria-live="polite">
        <span>{metric.label}</span>
        {rate === null ? (
          <small>{issue}</small>
        ) : (
          <>
            <strong className={tone(rate)}>{percent(rate)}</strong>
            {from && through && (
              <small className="event-range">
                <span>
                  {day(from.time)} {won(from.close)}
                </span>{' '}
                →{' '}
                <span>
                  {day(through.time)} {won(through.close)}
                </span>
              </small>
            )}
          </>
        )}
      </div>
      {rebased.map((r) => (
        <small key={r.time}>
          {day(r.time)} 기준가 변경 · 직전 종가 {won(r.previous)} → 기준가 {won(r.base)}
        </small>
      ))}
      {event.days.length > 0 && <FilingDays event={event} metric={metric} openChart={openChart} />}
    </section>
  )
}

type Cell = { event: FilingEvent; metric: EventMetric }

function EventTable({
  events,
  openChart,
}: {
  events: FilingEvent[]
  openChart: Props['openChart']
}) {
  const [time, setTime] = useVisitState('eventTime', 0)
  const [column, setColumn] = useVisitState('eventColumn', '첫날')
  const rows = useMemo(
    () => events.map((event) => event.metrics.map((metric) => ({ event, metric }))),
    [events],
  )
  const current = events.find((e) => e.time === time) ?? events[0]!
  const metric = current.metrics.find((m) => m.label === column)!
  function pick(cell: Cell) {
    setTime(cell.event.time)
    setColumn(cell.metric.label)
  }
  const { grid, move } = useTableCursor(rows, current.time + column, pick)
  return (
    <>
      <Overview event={current} metric={metric} openChart={openChart} />
      <div className="cursor-table event-rows" ref={grid}>
        <Table aria-label="접수일별 등락률">
          <thead>
            <tr>
              <th scope="col">접수일 · 공시</th>
              {eventPeriods.map((c) => (
                <th key={c} scope="col">
                  {c}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row, i) => {
              const { time: date, filings } = row[0]!.event
              const title =
                filings[0]!.title +
                (filings.length > 1 ? ' 외 ' + number(filings.length - 1) + '건' : '')
              return (
                <tr key={date}>
                  <th scope="row" title={title}>
                    {day(date)}
                    <small>{title}</small>
                  </th>
                  {row.map((cell, j) => {
                    const m = cell.metric
                    const text = m.rate === null ? '—' : percent(m.rate)
                    const label =
                      day(date) +
                      ' 접수 · ' +
                      m.label +
                      ' ' +
                      (m.issue || text) +
                      (m.rebased.length ? ' · 기준가 변경' : '')
                    const selected = m === metric
                    return (
                      <td key={m.label}>
                        <Button
                          aria-label={label}
                          title={label}
                          aria-pressed={selected}
                          tabIndex={selected ? 0 : -1}
                          style={
                            m.rate
                              ? calendarTint(m.rate > 0 ? 'red' : 'blue', Math.abs(m.rate) * 3)
                              : undefined
                          }
                          onClick={() => pick(cell)}
                          onKeyDown={(e) => move(e, cell, i, j)}
                        >
                          {text}
                          {m.rebased.length > 0 ? '*' : ''}
                        </Button>
                      </td>
                    )
                  })}
                </tr>
              )
            })}
          </tbody>
        </Table>
      </div>
    </>
  )
}

export function FilingWindow({ code, name, filters, filings, close, openChart }: Props) {
  const [basis, setBasis] = useVisitState('eventBasis', '첫날 종가')
  const bars = useResource(resources(code).candles, true)
  const sessions = useResource(storedSessions, true)
  const daily = bars.data?.get('일')
  const bounds = currentPeriod()
  const events = useMemo(
    () =>
      daily && sessions.data ? filingEvents(filings, daily, sessions.data, bounds, basis) : [],
    [filings, daily, sessions.data, bounds, basis],
  )
  return (
    <Dialog title={name + ' · 공시 전후 시세'} close={close} wide>
      <div className="event-window">
        <div className="row wrap">
          <b>{filters}</b>
          <small>
            공시 {number(filings.length)}건{' '}
            {events.length > 0 && ' · 접수일 ' + number(events.length) + '일'}
          </small>
          <CsvButton
            label="공시 전후 시세"
            title="접수일별로 등락률과 계산 근거를 한 줄씩 저장해요. 개별 공시는 공시 목록 CSV에서 볼 수 있어요."
            filename={
              'StockDeck-' +
              code +
              '-공시전후-' +
              basis.replace(' ', '') +
              '-' +
              events.length +
              '일.csv'
            }
            disabled={!events.length}
            contents={() => filingPricesCsv(code, filters, events, basis, bounds.latest)}
          />
        </div>
        <div className="row wrap">
          <span>1·5·20일 뒤 비교 기준</span>
          <Segmented
            label="공시 이후 비교 기준"
            options={afterBases}
            value={basis}
            onChange={setBasis}
          />
          <small>{basis === '첫날 종가' ? '첫날 등락 제외' : '첫날 등락 포함'}</small>
        </div>
        <small>
          첫날은 접수일 또는 그다음 첫 거래일이에요. 접수 시각을 알 수 없어 주가 변동을 공시의
          영향으로 단정할 수 없어요.
        </small>
        <Notice state={bars} source="KRX 일봉" />
        <Notice state={sessions} source="시장 거래일" />
        {events.length > 0 && <EventTable events={events} openChart={openChart} />}
        <small>
          직전 5일은 첫날 전까지의 5거래일이에요. 매일의 등락을 누적하며 배당은 제외해요. *는 기준가
          변경, —는 자료 부족이에요. 칸을 선택해 근거를 볼 수 있어요.
        </small>
        <small>
          OpenDART · 금융위원회 KRX 일봉 {day(bounds.oldest)} ~ {day(bounds.latest)}
        </small>
      </div>
    </Dialog>
  )
}
