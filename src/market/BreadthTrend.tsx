import { useState } from 'react'
import { Button, Slider } from '@/ui'
import { marketSeries, pointDifference, type MarketContext } from './context.ts'
import { compactWon, day, number, tone } from './format.ts'
import type { Market } from './rankings.ts'
import type { Listing } from './catalog.ts'
import { DirectionButton } from './DirectionButton.tsx'

export function BreadthTrend({
  data,
  market,
  stocks,
  chart,
  selectDay,
}: {
  data: MarketContext
  market: Market
  stocks: readonly Listing[]
  chart: (stock: Listing, time: number) => void
  selectDay: (day: number) => void
}) {
  const [windowSize, setWindowSize] = useState(20)
  const [index, setIndex] = useState<number | null>(null)
  const [pinned, setPinned] = useState(false)
  const points = marketSeries(data, market).slice(-windowSize)
  const days = data.days.slice(0, windowSize).toReversed()
  const n = points.length
  const i = Math.min(index ?? n - 1, n - 1)
  const current = points[i]
  const peak = Math.max(1, ...points.map((v) => v?.amount ?? 0))
  const reference = points.filter((v) => v !== null)
  const majority = reference.filter((p) => p.advance > 50).length
  const x = (j: number) => (100 * (j + 0.5)) / n
  const delta = current && pointDifference(current.difference)
  const ratio =
    current && Number.isFinite(current.amountRatio) ? current.amountRatio.toFixed(2) + '배' : '—'
  function reset() {
    setIndex(null)
    setPinned(false)
  }
  return (
    <section className="breadth-history" aria-label="시장 거래일별 추이">
      <div className="row wrap">
        <b>
          {market} · {day(days[i]!)}
        </b>
        {current && (
          <span>
            상승 <b className="up">{number(current.up)}</b> · 보합 {number(current.flat)} · 하락{' '}
            <b className="down">{number(current.down)}</b>
          </span>
        )}
        <div className="row push">
          <small>{pinned ? '날짜 고정됨' : '눌러 날짜 고정'}</small>
          {(data.days.length > 20 ? [20, 60] : [20]).map((period) => (
            <Button
              key={period}
              size="sm"
              aria-pressed={windowSize === period}
              onClick={() => {
                setWindowSize(period)
                reset()
              }}
            >
              {Math.min(period, data.days.length)}일
            </Button>
          ))}
        </div>
      </div>
      <div className="history-plot">
        <div className="history-values">
          <span>상승 비율</span>
          <b>{current ? current.advance.toFixed(1) + '%' : '—'}</b>
          <small className={tone(current?.difference ?? 0)}>전일 {delta ?? '—'}</small>
          <span>거래대금</span>
          <b>{current ? compactWon(current.amount) : '—'}</b>
          <small
            title={current?.mean ? '직전 20거래일 평균 ' + compactWon(current.mean) : undefined}
          >
            평균의 {ratio}
          </small>
        </div>
        <div
          className="history-bars"
          onPointerMove={(event) => {
            if (!pinned && event.pointerType === 'mouse' && !event.buttons) {
              const rect = event.currentTarget.getBoundingClientRect()
              setIndex(
                Math.min(
                  n - 1,
                  Math.max(0, Math.floor((n * (event.clientX - rect.left)) / rect.width)),
                ),
              )
            }
          }}
        >
          <span className="history-midline">50%</span>
          <svg viewBox="0 0 100 154" preserveAspectRatio="none" aria-hidden="true">
            {points.map(
              (p, j) =>
                p && (
                  <g key={p.time}>
                    {j > 0 && points[j - 1] && (
                      <line
                        x1={x(j - 1)}
                        y1={100 - points[j - 1]!.advance}
                        x2={x(j)}
                        y2={100 - p.advance}
                        stroke="var(--accent)"
                        vectorEffect="non-scaling-stroke"
                        strokeWidth="2"
                      />
                    )}
                    <rect
                      x={x(j) - 35 / n}
                      width={70 / n}
                      y={154 - (42 * p.amount) / peak}
                      height={(42 * p.amount) / peak}
                      fill={i === j ? 'var(--mint)' : 'var(--muted)'}
                      opacity={i === j ? 1 : 0.5}
                    />
                  </g>
                ),
            )}
          </svg>
          <i className="history-guide" style={{ left: x(i) + '%' }}>
            {current && <i style={{ top: 100 - current.advance }} />}
          </i>
          <Slider
            aria-label="시장 추이 날짜"
            aria-valuetext={
              day(days[i]!) +
              (current
                ? ' · 상승 비율 ' +
                  current.advance.toFixed(1) +
                  '% · 전일 대비 ' +
                  delta +
                  ' · 거래대금 ' +
                  compactWon(current.amount) +
                  ' · 직전 20거래일 평균 대비 ' +
                  ratio
                : ' · 자료 없음')
            }
            min={0}
            max={n - 1}
            value={i}
            onPointerDown={() => setPinned(true)}
            onChange={(e) => {
              setIndex(+e.target.value)
              setPinned(true)
            }}
          />
        </div>
      </div>
      <div className="row wrap history-axis">
        <small>{day(days[0]!)}</small>

        <small>{day(days[n - 1]!)}</small>
      </div>
      <div className="row wrap">
        <small>
          {reference.length
            ? '최근 ' +
              reference.length +
              '거래일 중 ' +
              majority +
              '일은 거래 종목의 절반 넘게 올랐어요.'
            : '저장된 거래일이 더 필요해요.'}{' '}
          거래대금은 선택일 직전 20거래일 평균과 비교해요.
        </small>
        <div className="push">
          <DirectionButton
            context={data}
            stocks={stocks}
            market={market}
            chart={chart}
            time={days[i]!}
          />
        </div>
        <Button size="sm" disabled={i === n - 1} onClick={() => selectDay(days[i]!)}>
          이 날짜 종목 보기
        </Button>
        <Button size="sm" disabled={i === n - 1 && !pinned} onClick={reset}>
          기준일로
        </Button>
      </div>
    </section>
  )
}
