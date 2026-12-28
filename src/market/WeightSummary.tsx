import { lazy, Suspense, useMemo, useState } from 'react'
import { Button, Dialog } from '@/ui'
import type { Listing } from './catalog.ts'
import { contributionFields, contributions, type Contributions } from './contributions.ts'
import { day, number, tone } from './format.ts'
import { averageText, describeWeight } from './impactReading.ts'
import { Notice } from './Notice.tsx'
import type { MarketContext } from './context.ts'
import type { Market } from './rankings.ts'
import { resource } from './resource.ts'
import { loadDay } from './sessions.ts'
import { useResource } from './useData.ts'
import './weightSummary.css'

const Sheet = lazy(() =>
  import('./ContributionSheet.tsx').catch(() => ({
    default: () => <p role="alert">기여도를 열 수 없어요. 연결을 확인하고 새로고침하세요.</p>,
  })),
)
const Trend = lazy(() =>
  import('./WeightTrend.tsx').catch(() => ({
    default: () => (
      <p role="alert">평균 추이를 불러오지 못했어요. 연결을 확인하고 새로고침하세요.</p>
    ),
  })),
)

type Props = {
  stocks: readonly Listing[]
  market: Market
  time: number
  base: number
  chart: (stock: Listing, time: number) => void
}

export function WeightOverview({ data, chart }: { data: Contributions; chart: Props['chart'] }) {
  const [show, setShow] = useState(false)
  const [trend, setTrend] = useState(false)
  return (
    <>
      <section className="weight-summary" aria-label="시장 평균 등락률">
        <div>
          <b>{describeWeight(data)}</b>
          <small>
            {data.market} · {number(data.rows.length)}종목 · {day(data.base)} 시총 기준 · 자체 계산
          </small>
        </div>
        <dl>
          {contributionFields.map((key) => (
            <div key={key}>
              <dt>{key}</dt>
              <dd className={tone(data.totals[key])}>{averageText(data.totals[key], key)}</dd>
            </div>
          ))}
        </dl>
        <div className="row wrap">
          <Button
            aria-haspopup="dialog"
            variant="secondary"
            size="sm"
            onClick={() => setShow(true)}
          >
            종목별 기여도
          </Button>
          <Button aria-haspopup="dialog" size="sm" icon="trend" onClick={() => setTrend(true)}>
            평균 추이
          </Button>
        </div>
      </section>
      {show && (
        <Dialog title="종목별 등락 기여도" wide close={() => setShow(false)}>
          <Suspense fallback={<p role="status">종목별 기여도를 준비하고 있어요.</p>}>
            <Sheet data={data} chart={(stock) => chart(stock, data.time)} />
          </Suspense>
        </Dialog>
      )}
      {trend && (
        <Dialog title="시총 가중과 단순 평균 추이" wide close={() => setTrend(false)}>
          <Suspense fallback={<p role="status">평균 추이를 준비하고 있어요.</p>}>
            <Trend current={data} chart={chart} />
          </Suspense>
        </Dialog>
      )}
    </>
  )
}

function Load({ stocks, market, time, base, chart }: Props) {
  const previous = useResource(
    useMemo(() => resource(() => loadDay(base)), [base]),
    true,
  )
  const data = useMemo(
    () => previous.data && contributions(stocks, previous.data, market, time, base),
    [stocks, previous.data, market, time, base],
  )
  if (!data || previous.error) return <Notice state={previous} source={day(base) + ' 시가총액'} />
  if (!data.rows.length)
    return <small role="status">전 거래일 시총과 당일 등락을 함께 확인할 종목이 없어요.</small>
  return <WeightOverview data={data} chart={chart} />
}

export function WeightSummary({
  history,
  ...props
}: Omit<Props, 'base'> & { history?: MarketContext }) {
  if (!history) return null
  const base = history.days[1]
  if (!base) return <small>전 거래일 시총 자료가 없어 가중 평균을 계산하지 않았어요.</small>
  return <Load {...props} base={base} />
}
