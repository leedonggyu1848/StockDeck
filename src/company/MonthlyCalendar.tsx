import { useMemo, useState } from 'react'
import { Button, Dialog, IconButton, Select } from '@/ui'
import type { Quote } from '../market/catalog.ts'
import { currentPeriod } from '../market/connectionState.ts'
import { compactWon, day, number, percent, tone, won } from '../market/format.ts'
import { Notice } from '../market/Notice.tsx'
import { storedSessions } from '../market/sessions.ts'
import { useResource, type StockData } from '../market/useData.ts'
import { monthlyCalendar, yearlyCalendar, type CalendarDay, type PriceMonth } from './monthly.ts'
import './calendar.css'

const weekdays = ['일', '월', '화', '수', '목', '금', '토']
const change = (n: number) => (Number.isFinite(n) ? (n > 0 ? '+' : '') + n.toFixed(1) : '—')
const heat = (rate: number, scale: number) => {
  if (!Number.isFinite(rate) || !rate) return undefined
  const amount = Math.min(45, 9 + Math.abs(rate) * scale)
  return {
    backgroundColor:
      'color-mix(in srgb, var(' +
      (rate > 0 ? '--red' : '--blue') +
      ') ' +
      amount +
      '%, var(--field))',
  }
}
function YearGrid({
  months,
  month,
  select,
}: {
  months: PriceMonth[]
  month: PriceMonth
  select: (value: PriceMonth) => void
}) {
  const years = useMemo(() => yearlyCalendar(months), [months])
  return (
    <div className="calendar-years" aria-label="연도별 월간 등락률" role="group">
      <div className="calendar-year calendar-months">
        <span>%</span>
        {Array.from({ length: 12 }, (_, i) => (
          <span key={i}>{i + 1}월</span>
        ))}
      </div>
      {years.map(([year, row]) => (
        <div className="calendar-year" key={year}>
          <b>{year}</b>
          {row.map((item, i) =>
            item ? (
              <Button
                key={i}
                tabIndex={-1}
                style={heat(item.rate, 1.8)}
                aria-pressed={item === month}
                title={item.key + ' · ' + percent(item.rate)}
                aria-label={
                  item.key +
                  ' 월간 등락률 ' +
                  (Number.isFinite(item.rate) ? percent(item.rate) : '자료 부족') +
                  (item.partial ? ' · 일부 기간' : '')
                }
                onClick={() => select(item)}
              >
                <span>{i + 1}월</span>
                <b>
                  {change(item.rate)}
                  {item.partial && '*'}
                </b>
              </Button>
            ) : (
              <span key={i} className="calendar-empty" />
            ),
          )}
        </div>
      ))}
    </div>
  )
}

function MonthGrid({
  month,
  entry,
  select,
}: {
  month: PriceMonth
  entry: CalendarDay
  select: (v: CalendarDay) => void
}) {
  const offset = new Date(month.start).getUTCDay()
  return (
    <div className="calendar-days" role="group" aria-label="거래일별 등락률">
      {weekdays.map((w) => (
        <small key={w}>{w}</small>
      ))}
      {month.days.map((item) => {
        const n = new Date(item.time).getUTCDate()
        const position = offset + n - 1
        return (
          <Button
            key={item.time}
            aria-pressed={item === entry}
            style={{
              ...heat(item.rate, 6),
              gridColumn: (position % 7) + 1,
              gridRow: Math.floor(position / 7) + 2,
            }}
            aria-label={
              day(item.time) +
              ' 일별 등락률 ' +
              (Number.isFinite(item.rate) ? percent(item.rate) : '자료 부족')
            }
            onClick={() => select(item)}
          >
            <span>{n}</span>
            <b>{change(item.rate)}</b>
          </Button>
        )
      })}
    </div>
  )
}

function DayDetail({
  entry,
  open,
  format,
}: {
  entry: CalendarDay
  open: (time: number) => void
  format: (n: number) => string
}) {
  const { bar, time, rate } = entry
  return (
    <section className="calendar-detail" aria-label="선택일 상세">
      <b>
        {day(time)} ({weekdays[new Date(time).getUTCDay()]})
      </b>
      {bar ? (
        <>
          <div className="row wrap">
            <strong>{won(bar.close)}</strong>
            <b className={tone(rate)}>{percent(rate)}</b>
          </div>
          <dl>
            {[
              ['등락 기준가', bar.reference && bar.reference > 0 ? won(bar.reference) : '—'],
              ['시가', won(bar.open)],
              ['고가', won(bar.high)],
              ['저가', won(bar.low)],
              ['거래량', number(bar.volume) + '주'],
              ['거래대금', bar.amount == null ? '—' : format(bar.amount)],
            ].map(([key, value]) => (
              <div key={key}>
                <dt>{key}</dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>
          <Button icon="chart" variant="secondary" onClick={() => open(time)}>
            이 날짜 일봉 열기
          </Button>
        </>
      ) : (
        <span>
          {entry.unchecked
            ? '시장 시세를 아직 확인하지 않은 날이에요.'
            : '시장 거래일이지만 이 종목의 유효한 일봉이 없어요.'}
        </span>
      )}
    </section>
  )
}

type Props = { quote: Quote; candles: StockData['candles']; open: (time: number) => void }
function Calendar({ quote, candles, open }: Props) {
  const sessions = useResource(storedSessions, true)
  const [time, setTime] = useState(quote.time)
  const [exact, setExact] = useState(false)
  const format = exact ? won : compactWon
  const daily = candles.data?.get('일')
  const months = useMemo(
    () =>
      daily && sessions.data
        ? monthlyCalendar(daily, sessions.data, {
            oldest: currentPeriod().oldest,
            latest: quote.time,
          })
        : [],
    [daily, sessions.data, quote.time],
  )
  if (!daily || !sessions.data)
    return (
      <>
        <Notice state={candles} source="KRX 일봉" />
        <Notice state={sessions} source="거래일 목록" />
      </>
    )
  const month = months.find((m) => m.key === day(time).slice(0, 7)) ?? months.at(-1)
  if (!month) return <p>저장된 거래일에 유효한 일봉이 없어요.</p>
  const entry = month.days.find((d) => d.time === time) ?? month.days.at(-1)!
  const index = months.indexOf(month)
  const pick = (m: PriceMonth) => setTime((m.days.findLast((d) => d.bar) ?? m.days.at(-1)!).time)
  const missing = month.days.length - month.up - month.down - month.flat
  return (
    <div className="monthly-calendar">
      <div className="row wrap">
        <b>월간 누적 등락률 (%)</b>
        <Button
          className="calendar-amount"
          size="sm"
          aria-label="거래대금 원 단위로 보기"
          aria-pressed={exact}
          onClick={() => setExact(!exact)}
        >
          원 단위
        </Button>
        <small className="push">KRX · {day(quote.time)}까지 · * 일부 기간 · — 자료 부족</small>
      </div>
      <YearGrid months={months} month={month} select={pick} />
      <div className="row wrap calendar-summary">
        <div className="row">
          <IconButton
            icon="forward"
            className="calendar-prev"
            label="이전 월"
            disabled={index === 0}
            onClick={() => pick(months[index - 1]!)}
          />
          <Select
            aria-label="시세 달력 월 선택"
            value={month.key}
            onChange={(e) => pick(months.find((m) => m.key === e.target.value)!)}
          >
            {months.toReversed().map((m) => (
              <option key={m.key}>{m.key}</option>
            ))}
          </Select>
          <IconButton
            icon="forward"
            label="다음 월"
            disabled={index === months.length - 1}
            onClick={() => pick(months[index + 1]!)}
          />
          <strong className={tone(month.rate)}>{percent(month.rate)}</strong>
        </div>
        <span>
          상승 {month.up} · 보합 {month.flat} · 하락 {month.down}
          {missing > 0 && ' · 자료 부족 ' + missing}
        </span>
        {Number.isFinite(month.amount) && (
          <small className="push">월 거래대금 {format(month.amount)}</small>
        )}
      </div>
      <div className="calendar-body">
        <MonthGrid month={month} entry={entry} select={(d) => setTime(d.time)} />
        <DayDetail entry={entry} open={open} format={format} />
      </div>
      <small className="calendar-footnote">
        {day(month.days[0]!.time)} – {day(month.days.at(-1)!.time)} · 일봉 {month.count}개. 매일
        종가를 등락 기준가로 나눈 비율을 곱해 월간 등락률을 계산해요. 현금배당은 제외해요.
        {!!missing &&
          ' 유효한 일봉이나 등락 기준가가 없는 날은 —로 표시하고 해당 월의 누적 등락률을 비워 둬요.'}
      </small>
    </div>
  )
}

export function MonthlyCalendar(props: Props) {
  const [visible, setVisible] = useState(false)
  return (
    <>
      <Button
        className="calendar-trigger"
        icon="calendar"
        aria-label="월별 시세 달력"
        title="월별 시세 달력"
        onClick={() => setVisible(true)}
      >
        <span>시세 달력</span>
      </Button>
      {visible && (
        <Dialog title={props.quote.name + ' · 월별 시세 달력'} close={() => setVisible(false)} wide>
          <Calendar
            {...props}
            open={(time) => {
              setVisible(false)
              props.open(time)
            }}
          />
        </Dialog>
      )}
    </>
  )
}
