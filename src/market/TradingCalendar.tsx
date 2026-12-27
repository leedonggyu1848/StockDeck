import { useMemo, useState } from 'react'
import { Button, Dialog, Segmented } from '@/ui'
import { calendarTint, weekdays, MonthGrid, MonthPicker, YearGrid } from './CalendarGrid.tsx'
import { currentPeriod } from './connectionState.ts'
import { pointDifference } from './context.ts'
import { compactWon, day, number, won } from './format.ts'
import {
  calendarSource,
  marketCalendar,
  type MarketDate,
  type MarketMonth,
} from './marketCalendar.ts'
import { BreadthStrip } from './MarketSummary.tsx'
import { Notice } from './Notice.tsx'
import type { Market } from './rankings.ts'
import { storedSessions } from './sessions.ts'
import { markets } from './stockList.ts'
import { useResource } from './useData.ts'

const fields = ['상승 종목 비율', '거래대금'] as const
type Field = (typeof fields)[number]
const share = (v: number) => (Number.isFinite(v) ? v.toFixed(1) + '%' : '—')

function cell(item: MarketDate | MarketMonth, field: Field, maximum: number) {
  const isAmount = field === '거래대금'
  const { amount, advance } = item
  const daily = 'time' in item
  const label =
    (daily ? day(item.time) + ' ' : '일평균 ') +
    field +
    ' ' +
    (isAmount ? compactWon(amount) : share(advance))
  const n = isAmount ? amount / 1e12 : advance
  return {
    label,
    text: !Number.isFinite(n) ? '—' : n > 0 && n < 0.05 ? '<0.1' : n.toFixed(1),
    style: isAmount
      ? calendarTint('accent', (36 * amount) / maximum)
      : calendarTint(advance > 50 ? 'red' : 'blue', Math.abs(advance - 50) * (daily ? 1 : 3)),
  }
}

function Detail({
  month,
  entry,
  open,
}: {
  month: MarketMonth
  entry: MarketDate
  open: () => void
}) {
  const { counts, amount, time, advance } = entry
  const ratio =
    month.amount > 0 && Number.isFinite(amount) ? (amount / month.amount).toFixed(2) + '배' : '—'
  return (
    <section className="calendar-detail" aria-label="선택한 날의 시장">
      <b>
        {day(time)} ({weekdays[new Date(time).getUTCDay()]})
      </b>
      {counts ? (
        <>
          <div className="row wrap">
            상승 비율 <strong>{share(advance)}</strong>
            <small className="push">월평균 대비 {pointDifference(advance - month.advance)}</small>
          </div>
          <BreadthStrip summary={counts} />
          <div className="row wrap calendar-counts">
            <span className="up">상승 {number(counts.up)}</span>
            <span>보합 {number(counts.flat)}</span>
            <span className="down">하락 {number(counts.down)}</span>
          </div>
          <dl>
            <div>
              <dt>거래대금</dt>
              <dd title={won(amount)}>{compactWon(amount)}</dd>
            </div>
            <div>
              <dt>이달 일평균 대비</dt>
              <dd>{ratio}</dd>
            </div>
          </dl>
          <Button variant="secondary" icon="grid" onClick={open}>
            이 날짜 시장 보기
          </Button>
        </>
      ) : (
        <span>
          {entry.unchecked
            ? '시장 시세를 아직 확인하지 않은 날이에요.'
            : '이 시장의 거래 집계가 없어요.'}
        </span>
      )}
    </section>
  )
}

type Props = { time: number; market: Market; open: (time: number, market: Market) => void }
function Calendar({ time, market: initial, open }: Props) {
  const history = useResource(calendarSource, true)
  const sessions = useResource(storedSessions, true)
  const [market, setMarket] = useState(initial)
  const [selected, setSelected] = useState(time)
  const [field, setField] = useState<Field>('상승 종목 비율')
  const months = useMemo(
    () =>
      history.data && sessions.data
        ? marketCalendar(history.data, sessions.data, market, currentPeriod())
        : [],
    [history.data, sessions.data, market],
  )
  if (!history.data || !sessions.data)
    return (
      <>
        <Notice state={history} source="시장 달력" />
        <Notice state={sessions} source="거래일 목록" />
      </>
    )
  const month = months.find((m) => m.key === day(selected).slice(0, 7)) ?? months.at(-1)
  if (!month || !history.data.length) return <p>저장된 기간에 시장 집계가 없어요.</p>
  const entry = month.days.find((d) => d.time === selected) ?? month.days.at(-1)!
  const pick = (m: MarketMonth) =>
    setSelected((m.days.findLast((d) => d.counts) ?? m.days.at(-1)!).time)
  const monthlyMax = Math.max(1, ...months.map((m) => m.amount).filter(Number.isFinite))
  const dayMax = Math.max(1, ...month.days.map((d) => d.amount).filter(Number.isFinite))
  const amount = field === '거래대금'
  const unit = amount ? '조 원' : '%'
  return (
    <div className="monthly-calendar market-calendar">
      <div className="row wrap">
        <Segmented label="달력 시장" options={markets} value={market} onChange={setMarket} />
        <Segmented label="시장 달력 지표" options={fields} value={field} onChange={setField} />
        <small className="push">KRX · {day(currentPeriod().latest)}까지</small>
      </div>
      <div className="row wrap">
        <b>
          월별 일평균 {field} ({unit})
        </b>
        <small>
          {amount ? (
            '표 안에서 금액이 클수록 진해요.'
          ) : (
            <>
              50% 기준 · <span className="up">높음</span> · <span className="down">낮음</span>
            </>
          )}
        </small>
        <small className="push">* 일부 기간 · — 자료 부족</small>
      </div>
      <YearGrid
        label="시장 월별 일평균"
        months={months}
        month={month}
        select={pick}
        unit={unit}
        cell={(m) => cell(m, field, monthlyMax)}
      />
      <div className="row wrap calendar-summary">
        <div className="row">
          <MonthPicker label="시장 달력 월 선택" months={months} month={month} select={pick} />
          <strong>{amount ? compactWon(month.amount) : share(month.advance)}</strong>
        </div>
        <span>
          상승 종목이 과반인 날 <b>{month.majority}일</b> / {month.observed}거래일
        </span>
        <small className="push">
          일별 {field} ({unit})
        </small>
      </div>
      <div className="calendar-body">
        <MonthGrid
          month={month}
          entry={entry}
          label="시장 일별 값"
          select={(d) => setSelected(d.time)}
          cell={(d) => cell(d, field, dayMax)}
        />
        <Detail entry={entry} month={month} open={() => open(entry.time, market)} />
      </div>
      <small className="calendar-footnote">
        매일 거래된 종목 중 등락률이 있는 종목을 기준으로 상승 비율을 구해요. 거래대금은 거래된
        종목의 합계예요. 월평균은 확인한 거래일의 값을 하루씩 같은 비중으로 평균해요. 날짜를 고르면
        그날의 종목을 열 수 있어요.
      </small>
    </div>
  )
}

export function TradingCalendar({ time, market, open }: Props) {
  const [show, setShow] = useState(false)
  return (
    <>
      <Button
        size="sm"
        icon="calendar"
        className="market-calendar-trigger"
        onClick={() => setShow(true)}
      >
        시장 달력
      </Button>
      {show && (
        <Dialog title="시장 달력" wide close={() => setShow(false)}>
          <Calendar
            time={time}
            market={market}
            open={(t, m) => {
              setShow(false)
              open(t, m)
            }}
          />
        </Dialog>
      )}
    </>
  )
}
