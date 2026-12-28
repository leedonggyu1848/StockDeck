import { useMemo, useState } from 'react'
import { Button } from '@/ui'
import { BaselineSummary } from './BaselineSummary.tsx'
import { BriefTrend } from './BriefTrend.tsx'
import type { Listing } from './catalog.ts'
import { currentPeriod } from './connectionState.ts'
import type { MarketContext } from './context.ts'
import { dailyBrief, type MarketColumn } from './dayBrief.ts'
import { compactWon, day, number, percent, tone, won } from './format.ts'
import { BreadthStrip } from './MarketSummary.tsx'
import { HistoryGap, Notice } from './Notice.tsx'
import { listedChange } from './rankings.ts'
import { resource, type Resource } from './resource.ts'
import { loadDay, storedSessions } from './sessions.ts'
import { useResource } from './useData.ts'
import { WeightOverview } from './WeightSummary.tsx'
import './dailyBrief.css'
import '../ui/briefPrint.css'
import './dailyPrint.css'

type Props = {
  time: number
  stocks: readonly Listing[]
  history: Resource<MarketContext>
  openMarket: (market: Listing['market']) => void
  selectDay: (time: number) => void
  chart: (stock: Listing, time: number) => void
}
type ColumnProps = Omit<Props, 'stocks'> & { column: MarketColumn; max: number }

function Leaders({ column, chart, time }: Pick<ColumnProps, 'column' | 'chart' | 'time'>) {
  const { leaders, summary: s } = column
  if (!leaders.length) return <small>거래대금이 있는 종목이 없어요.</small>
  return (
    <section aria-label="거래대금 상위 종목" className="brief-leaders">
      <div className="row wrap">
        <b>거래대금 상위 {leaders.length}개</b>
        {Number.isFinite(s.concentration) && (
          <small>시장 대금의 {s.concentration.toFixed(1)}%</small>
        )}
        <small className="push">누르면 일봉 보기</small>
      </div>
      {leaders.map((stock, i) => {
        const amount = stock.quote!.amount
        const rate = listedChange(stock)
        return (
          <Button
            key={stock.code}
            size="sm"
            aria-label={[stock.name, stock.code, won(amount), percent(rate), '기준일 차트'].join(
              ' · ',
            )}
            title={stock.name + ' · ' + stock.code + ' · ' + won(amount)}
            onClick={() => chart(stock, time)}
          >
            <small>{i + 1}</small>
            <span>{stock.name}</span>
            <span>{compactWon(amount)}</span>
            <b className={tone(rate)}>{percent(rate)}</b>
          </Button>
        )
      })}
    </section>
  )
}

function Column(props: ColumnProps) {
  const {
    column: { market, summary: s, reference, weights },
    max,
    time,
    selectDay,
    openMarket,
    history,
    chart,
  } = props
  const baseline = reference?.baseline
  return (
    <section className="brief-market" aria-label={market + ' 하루 요약'}>
      <div className="row wrap">
        <h3>{market}</h3>
        <BaselineSummary
          source={history}
          summary={s}
          market={market}
          time={time}
          open={selectDay}
          compact
        />
        <Button
          size="sm"
          className="push"
          aria-label={market + ' 등락 분포 보기'}
          onClick={() => openMarket(market)}
        >
          등락 분포
        </Button>
      </div>
      <div className="brief-figures">
        <BriefTrend kind="advance" value={s.advance} data={baseline} max={100} />
        <BriefTrend kind="amount" value={s.amount} data={baseline} max={max} />
        {reference?.issue && <small>{reference.issue}</small>}
        <BreadthStrip summary={s} />
        <div className="brief-counts">
          <span className="up">상승 {number(s.up)}</span>
          <span>보합 {number(s.flat)}</span>
          <span className="down">하락 {number(s.down)}</span>
          <span>
            중앙값 <b className={tone(s.median)}>{percent(s.median)}</b>
          </span>
        </div>
      </div>
      {weights ? (
        <WeightOverview data={weights} chart={chart} />
      ) : (
        <small>전 거래일 시총과 기준일 가격을 함께 확인한 비교 자료가 없어요.</small>
      )}
      <Leaders {...props} />
    </section>
  )
}

function ReadingGuide() {
  const [open, setOpen] = useState(false)
  return (
    <div className="brief-guide">
      <Button size="sm" aria-expanded={open} onClick={() => setOpen(!open)}>
        수치 읽는 법 {open ? '접기' : '보기'}
      </Button>
      <dl>
        <div>
          <dt>상승 비율</dt>
          <dd>
            등락률이 있는 거래 종목 중 오른 종목의 비율이에요. 50%에서 60%로 커지면 차이는 10%p예요.
          </dd>
        </div>
        <div>
          <dt>거래대금</dt>
          <dd>
            하루 거래 금액을 더한 값이에요. 평균보다 20% 적다면 평소 100원어치가 거래될 때
            80원어치가 거래된 셈이에요.
          </dd>
        </div>
        <div>
          <dt>가중치</dt>
          <dd>
            시총 가중 평균은 전 거래일 시가총액이 클수록 비중이 커요. 단순 평균은 종목마다 비중이
            같아요.
          </dd>
        </div>
      </dl>
    </div>
  )
}

export default function DailyBrief({ stocks, ...props }: Props) {
  const { time, history } = props
  const context = useResource(history, true)
  const sessions = useResource(storedSessions, true)
  const base = context.data?.days[1]
  const prior = useResource(
    useMemo(() => resource(() => (base == null ? Promise.resolve([]) : loadDay(base))), [base]),
    base != null,
  )
  const data = useMemo(
    () =>
      dailyBrief({
        stocks,
        previous: prior.error ? undefined : prior.data,
        context: context.error ? undefined : context.data,
        records: sessions.error ? undefined : sessions.data,
        bounds: { oldest: currentPeriod().oldest, latest: time },
      }),
    [
      stocks,
      prior.data,
      prior.error,
      context.data,
      context.error,
      sessions.data,
      sessions.error,
      time,
    ],
  )
  const { overall: s, columns } = data
  const max = Math.max(
    1,
    ...columns.flatMap((c) => c.reference?.baseline?.points.map((p) => p.amount) ?? []),
  )
  const hasTrend = columns.some((c) => c.reference?.baseline)
  const busy = [sessions, context, ...(base != null ? [prior] : [])].some(
    (r) => !r.data && !r.error,
  )
  return (
    <article className="daily-brief print-brief" aria-label={day(time) + ' 하루 요약'}>
      <header>
        <div className="row wrap">
          <b>KRX · {day(time)} 종가</b>
          <span>
            전체 {number(s.count)}종목 중 {number(s.up)}종목 상승
          </span>
          <span>거래대금 {compactWon(s.amount)}</span>
          <Button
            size="sm"
            className="push"
            variant="secondary"
            disabled={busy}
            title="시장 요약만 인쇄해요. 인쇄 창에서 PDF로 저장할 수 있어요."
            onClick={() => window.print()}
          >
            인쇄 · PDF
          </Button>
        </div>
        <h2>{data.heading}</h2>
      </header>
      <Notice state={context} source="시장 집계" />
      <HistoryGap data={context.data} period={20} />
      <Notice state={sessions} source="시장 거래일" />
      {base != null && <Notice state={prior} source={day(base) + ' 시가총액'} />}
      {hasTrend && (
        <small>
          선은 기준일까지 21거래일, 점선은 직전 20거래일 평균이에요. 두 시장에 같은 눈금을 썼어요.
          상승 비율 0 ~ 100% · 거래대금 0 ~ {compactWon(max)}
        </small>
      )}
      <div className="brief-columns">
        {columns.map((c) => (
          <Column key={c.market} column={c} max={max} {...props} />
        ))}
      </div>
      <footer>
        <ReadingGuide />
        <small>
          금융위원회 주식시세정보 · KRX 일별 시세 · 미거래 {number(s.idle)}종목 제외
          {s.missing > 0
            ? ' · 등락률 미제공 ' + number(s.missing) + '종목은 거래대금에만 포함'
            : ''}
        </small>
        <small>
          두 평균은 같은 시장에서 전일 시총과 당일 등락을 확인한 종목으로 계산해요. 공식 지수와 다를
          수 있어요. 차이는 반올림 전 수치를 사용해요.
        </small>
      </footer>
    </article>
  )
}
