import { useMemo, useState } from 'react'
import { Button, Dialog, Segmented } from '@/ui'
import { currentPeriod } from './connectionState.ts'
import type { MarketContext } from './context.ts'
import { compactWon, day } from './format.ts'
import { marketBaseline, type Baseline } from './marketBaseline.ts'
import { MarketScatter } from './MarketScatter.tsx'
import { Notice } from './Notice.tsx'
import type { Market } from './rankings.ts'
import type { Resource } from './resource.ts'
import { storedSessions } from './sessions.ts'
import { useResource } from './useData.ts'
import './baseline.css'

type Props = {
  time: number
  market: Market
  summary: { up: number; count: number; amount: number }
  source: Resource<MarketContext>
  open: (time: number) => void
}
const periods = ['직전 20일', '직전 60일'] as const
const share = (v: number) => v.toFixed(1) + '%'
function Stat({
  label,
  values,
  format,
}: {
  label: string
  values: Baseline['advance']
  format: (v: number) => string
}) {
  const { below, equal, above } = values
  return (
    <section aria-label={label + ' 비교'}>
      <div className="row wrap">
        <b>{label}</b>
        <strong className="push">{format(values.current)}</strong>
      </div>
      <dl>
        <div>
          <dt>평균</dt>
          <dd>{format(values.mean)}</dd>
        </div>
        <div>
          <dt>중앙값</dt>
          <dd>{format(values.median)}</dd>
        </div>
        <div>
          <dt>최소 ~ 최대</dt>
          <dd>
            {format(values.min)} ~ {format(values.max)}
          </dd>
        </div>
      </dl>
      <small>
        기준일보다 낮은 날 {below}일 · 높은 날 {above}일{equal ? ' · 같은 날 ' + equal + '일' : ''}
      </small>
    </section>
  )
}

function Reading({ data, open }: { data: Baseline; open: Props['open'] }) {
  return (
    <>
      <b className="baseline-summary">{data.summary}</b>
      <div className="baseline-stats">
        <Stat label="상승 종목 비율" values={data.advance} format={share} />
        <Stat label="거래대금" values={data.amount} format={compactWon} />
      </div>
      <MarketScatter data={data} open={open} />
      <small>
        점 하나는 하루예요. 점이나 날짜를 선택해 당시 종목을 열 수 있어요.{' '}
        {day(data.previous[0]!.time)} ~ {day(data.previous.at(-1)!.time)}의 각 거래일을 같은
        비중으로 비교해요. 등락률이 있는 거래 종목 중 상승한 비율을 구하고 비율 간 차이는 %p로
        표시해요.
      </small>
    </>
  )
}

export function BaselineSummary({ time, market, summary, source, open }: Props) {
  const context = useResource(source, false)
  const sessions = useResource(storedSessions, false)
  const [show, setShow] = useState(false)
  const [period, setPeriod] = useState<(typeof periods)[number]>(periods[0])
  const n = period === periods[0] ? 20 : 60
  const result = useMemo(() => {
    if (!context.data || !sessions.data || context.error || sessions.error) return
    const result = marketBaseline(
      context.data,
      sessions.data,
      { oldest: currentPeriod().oldest, latest: time },
      market,
      n,
    )
    const point = result.baseline?.today
    if (
      point &&
      (point.up !== summary.up || point.count !== summary.count || point.amount !== summary.amount)
    )
      return {
        issue: '선택일의 시장 요약과 종목별 시세가 달라요. 시세를 다시 확인하세요.',
        baseline: null,
      }
    return result
  }, [n, context.data, context.error, sessions.data, sessions.error, time, market, summary])
  return (
    <>
      <Button
        size="sm"
        className="baseline-trigger"
        aria-label="평소와 비교"
        aria-haspopup="dialog"
        onClick={() => setShow(true)}
      >
        <b>평소와 비교</b>
        {result?.baseline && <span>{result.baseline.summary}</span>}
      </Button>
      {show && (
        <Dialog wide title={market + ' · 평소와 비교'} close={() => setShow(false)}>
          <div className="baseline-dialog">
            <div className="row wrap">
              <b>{day(time)} 종가 기준</b>
              <Segmented
                label="평소와 비교할 기간"
                options={periods}
                value={period}
                onChange={setPeriod}
              />
            </div>
            <Notice state={context} source="시장 요약" />
            <Notice state={sessions} source="시장 거래일" />
            {result?.issue && <p role="status">{result.issue}</p>}
            {result?.baseline && (
              <Reading
                key={n}
                data={result.baseline}
                open={(t) => {
                  setShow(false)
                  open(t)
                }}
              />
            )}
          </div>
        </Dialog>
      )}
    </>
  )
}
