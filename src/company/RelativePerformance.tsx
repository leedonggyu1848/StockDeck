import { lazy, Suspense, useMemo } from 'react'
import { useVisitState } from './visits.tsx'
import { Button, Dialog } from '@/ui'
import { listings, type Listing } from '../market/catalog.ts'
import { marketPosition, peerReturns } from '../market/activity.ts'
import { contextSource, multiple, priceChange } from '../market/context.ts'
import { day, number, percent, tone, won } from '../market/format.ts'
import { HistoryGap, Notice } from '../market/Notice.tsx'
import { useResource } from '../market/useData.ts'
import './performance.css'

const PositionSheet = lazy(() =>
  import('./PositionSheet.tsx').catch(() => ({
    default: () => <p role="alert">종목 위치를 열 수 없어요. 연결을 확인하고 새로고침하세요.</p>,
  })),
)

function Turnover({
  value,
  mean,
  unit,
}: {
  value: number
  mean: number | null
  unit: '원' | '주'
}) {
  const ratio = multiple(value, mean)
  const format = (v: number) => (unit === '주' ? number(v) + '주' : won(v))
  return (
    <div>
      <span>{unit === '주' ? '거래량' : '거래대금'}</span>
      <b title={mean ? format(value) + ' / 평균 ' + format(mean) : undefined}>
        {Number.isFinite(ratio) ? ratio.toFixed(2) + '배' : '—'}
      </b>
    </div>
  )
}

export function RelativePerformance({ stock }: { stock: Listing }) {
  const [shown, setShown] = useVisitState('positionOpen', false)
  const quote = stock.quote
  const state = useResource(contextSource, !!quote?.volume && !stock.archived)
  const context = state.data
  const rows = useMemo(
    () => (context ? peerReturns(stock, listings, context) : []),
    [stock, context],
  )
  const rank = useMemo(() => marketPosition(stock, listings), [stock])
  if (stock.archived || !quote) return null
  if (!quote.volume)
    return (
      <small className="relative-note">
        기준일에 거래가 없어 등락률과 거래량 비교에서 제외했어요.
      </small>
    )
  if (!context) return <Notice source="시장 비교" state={state} />
  const history = context.activity[stock.code]
  const changed = history?.rebase
  const extent = Math.max(1, ...rows.map((r) => Math.abs(r.gap)).filter(Number.isFinite))
  return (
    <section className="company-block relative-performance">
      <div>
        <h3 className="wrap">
          같은 시장과 비교
          <small>
            {quote.market} · {day(quote.time)}
          </small>
          <Button
            size="sm"
            aria-haspopup="dialog"
            className="position-trigger"
            onClick={() => setShown(true)}
            title="같은 시장, 같은 시총 구간, 이 종목의 과거와 한 번에 비교해요."
          >
            종목 위치
          </Button>
        </h3>
        {shown && (
          <Dialog wide title={stock.name + ' · 종목 위치'} close={() => setShown(false)}>
            <Suspense fallback={<p role="status">종목 위치를 계산하고 있어요.</p>}>
              <PositionSheet key={stock.code} stock={stock} context={context} />
            </Suspense>
          </Dialog>
        )}
        <div className="relative-grid">
          <span>기간</span>
          <span>등락률</span>
          <span>시장 중앙값</span>
          <span>차이 (%p)</span>
          {rows.map((row) => (
            <div key={row.n} className="relative-row">
              <span>{row.n}일</span>
              <b className={tone(row.rate)}>{percent(row.rate)}</b>
              <span>{percent(row.median)}</span>
              <span className="relative-gap">
                <i aria-hidden="true">
                  {Number.isFinite(row.gap) && (
                    <i
                      className={tone(row.gap)}
                      style={{
                        width: (Math.abs(row.gap) * 50) / extent + '%',
                        left: row.gap < 0 ? undefined : '50%',
                        right: row.gap < 0 ? '50%' : undefined,
                      }}
                    />
                  )}
                </i>
                <b className={tone(row.gap)}>
                  {Number.isFinite(row.gap) ? percent(row.gap).slice(0, -1) : '—'}
                </b>
              </span>
            </div>
          ))}
        </div>
      </div>
      <div className="relative-detail">
        {rank && (
          <div>
            하루 등락률{' '}
            <b>
              {number(rank.count)}종목 중 {rank.ties > 1 ? '공동 ' : ''}
              {number(rank.rank)}위
            </b>
          </div>
        )}
        {history && (
          <>
            <Turnover value={quote.volume} mean={history.meanVolume} unit="주" />
            <Turnover value={quote.amount} mean={history.meanAmount} unit="원" />
          </>
        )}
        <HistoryGap data={context} />
        <small>배수는 직전 20거래일 평균 대비예요.</small>
        {changed && (
          <details className="rebase-note">
            <summary>기준가 변경 · {day(changed.time)}</summary>
            <p>
              전일 종가 {won(changed.previous)} → 등락 기준가 {won(changed.base)}. 이 날짜를 포함한
              기간은 원주가 두 개만 비교했을 때와 등락률이 달라질 수 있어요.
            </p>
            {rows.map((r) => {
              if (r.n === 1 || !r.base || changed.time <= r.base || !Number.isFinite(r.rate))
                return null
              const raw = priceChange(stock.price, history[`close${r.n}`])
              return (
                <div key={r.n}>
                  {r.n}일 · 일별 누적 {percent(r.rate)} · 원주가 단순 비교 {percent(raw)}
                </div>
              )
            })}
          </details>
        )}
        <details>
          <summary>기준일과 비교 종목 수</summary>
          <p>
            1일은 공표 등락률이에요. 나머지는 각 거래일 종가를 그날의 등락 기준가로 나눈 비율을 곱해
            계산해요. 현금배당은 포함하지 않아요. 중앙값은 같은 시장에서 값을 계산할 수 있는 종목을
            순서대로 놓았을 때 가운데 값이에요. 차이는 반올림 전 등락률에서 중앙값을 뺀 값이에요.
          </p>
          {rows.map((r) => (
            <div key={r.n}>
              {r.n}일 · {r.n === 1 ? '전일 대비' : r.base ? day(r.base) + ' 대비' : '자료 부족'} ·{' '}
              {number(r.count)}종목
            </div>
          ))}
          <p>
            직전 20거래일 중 하루라도 거래 기록이 없으면 배수를 표시하지 않아요. 기준가가 바뀐
            구간은 거래량 배수도 제외해요.
          </p>
        </details>
      </div>
    </section>
  )
}
