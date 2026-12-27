import { useMemo, useState } from 'react'
import { Button, Dialog } from '@/ui'
import type { Quote } from '../market/catalog.ts'
import { currentPeriod } from '../market/connectionState.ts'
import { compactWon, day, number, percent, tone, won } from '../market/format.ts'
import { Notice } from '../market/Notice.tsx'
import { storedSessions } from '../market/sessions.ts'
import { useResource, type StockData } from '../market/useData.ts'
import { monthlyCalendar, type CalendarDay, type PriceMonth } from './monthly.ts'
import {
  calendarTint,
  weekdays,
  YearGrid,
  MonthPicker,
  MonthGrid,
} from '../market/CalendarGrid.tsx'

const change = (n: number) => (Number.isFinite(n) ? (n > 0 ? '+' : '') + n.toFixed(1) : '—')
const heat = (rate: number, scale: number) =>
  calendarTint(rate > 0 ? 'red' : 'blue', Math.abs(rate) * scale)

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
      <YearGrid
        months={months}
        month={month}
        select={pick}
        unit="%"
        label="연도별 월간 등락률"
        cell={(item) => ({
          label: '월간 등락률 ' + (Number.isFinite(item.rate) ? percent(item.rate) : '자료 부족'),
          text: change(item.rate),
          style: heat(item.rate, 1.8),
        })}
      />
      <div className="row wrap calendar-summary">
        <div className="row">
          <MonthPicker label="시세 달력 월 선택" months={months} month={month} select={pick} />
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
        <MonthGrid
          month={month}
          entry={entry}
          select={(d) => setTime(d.time)}
          label="거래일별 등락률"
          cell={(d) => ({
            label:
              day(d.time) +
              ' 일별 등락률 ' +
              (Number.isFinite(d.rate) ? percent(d.rate) : '자료 부족'),
            text: change(d.rate),
            style: heat(d.rate, 6),
          })}
        />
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
