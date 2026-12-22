import { useAnalysis } from './useAnalysis.ts'
import { usesToss } from '../../market/series.ts'
import { selection } from './selection.ts'
import { live } from '../../market/mode.ts'
import { useEffect, useMemo, useState } from 'react'
import { findListing, listings } from '../../market/catalog.ts'
import { marketBars } from '../../market/history.ts'
import { percent, tone } from '../../market/format.ts'
import { Button, Select, FormStack, Trend } from '@/ui'
import { dateTime } from '../events/events.ts'
import type { ChartState } from '../model.ts'
import { Metrics } from './Metrics.tsx'
import { mean, type Period } from './stats.ts'
import type { Match, Query } from './patterns.ts'

type Props = { chart: ChartState; range: Period; locate: (match: Match) => void }

function Results({
  chart,
  range,
  locate,
  rows,
  horizon,
}: Props & { rows: Match[]; horizon: number }) {
  if (!rows.length)
    return (
      <p className="empty-message">
        선택한 구간보다 앞선 시점에 비교할 사례가 없어요. 구간을 줄여 보세요.
      </p>
    )
  const returns = rows.map((s) => s.forward)
  const current = marketBars(chart.stock, chart.interval, chart.display, chart.minutePeriod).slice(
    range[0],
    range[1] + 1,
  )
  const curve = (bars: readonly { close: number }[]) =>
    bars.map((b) => Math.log(b.close / (bars[0]?.close ?? 1)))
  const target = curve(current)
  const bins = [-Infinity, -5, -2, 0, 2, 5, Infinity]
  const heights = bins
    .slice(1)
    .map((upper, i) => returns.filter((x) => x >= (bins[i] ?? 0) && x < upper).length)
  const max = Math.max(...heights)
  return (
    <>
      <Metrics
        rows={[
          ['유사 사례', rows.length + '건'],
          [horizon + '봉 후 평균', percent(mean(returns))],
          [
            '상승 비율',
            ((100 * returns.filter((v) => v > 0).length) / rows.length).toFixed(1) + '%',
          ],
          ['최저 / 최고', percent(Math.min(...returns)) + ' / ' + percent(Math.max(...returns))],
        ]}
      />
      <div className="distribution" aria-label={horizon + '봉 뒤 수익률 분포'}>
        {heights.map((n, i) => (
          <div key={i}>
            <small>{n}</small>
            <span
              style={{
                height: Math.max(1, (n * 42) / max),
                background: i < 3 ? 'var(--blue)' : 'var(--red)',
              }}
            />
            <small>{['−5 미만', '−5 ~ −2', '−2 ~ 0', '0 ~ 2', '2 ~ 5', '5% 이상'][i]}</small>
          </div>
        ))}
      </div>
      <small>
        보라색은 선택 구간, 회색은 과거 사례예요. 종가와 거래량을 로그 변환해 상관계수를 구하고 가중
        평균에 100을 곱한 점수예요. 과거 결과는 미래 수익을 보장하지 않아요.
      </small>
      <div className="patterns">
        {rows.map((match) => {
          const stock = findListing(match.code)
          if (!stock) return null
          const sample =
            match.sample ??
            marketBars(stock, chart.interval, chart.display, chart.minutePeriod).slice(
              match.from,
              match.to + 1,
            )
          const first = sample[0],
            last = sample.at(-1)
          if (!first || !last) return null
          return (
            <Button
              className="pattern-row"
              key={match.code + match.from}
              onClick={() => locate(match)}
              title="새 탭에서 구간 차트 열기"
            >
              <span>
                <b>
                  {stock.name} · {match.score.toFixed(1)}점
                </b>
                <small>
                  {dateTime(first.time, chart.interval)} – {dateTime(last.time, chart.interval)}
                </small>
                <small>
                  가격 {match.price.toFixed(2)} · 거래량 {match.volume.toFixed(2)}
                </small>
              </span>
              <span className="pattern-mini">
                <Trend
                  label="가격 패턴 비교"
                  lines={[
                    { values: curve(sample), color: 'var(--muted)' },
                    { values: target, color: 'var(--accent)' },
                  ]}
                />
              </span>
              <span className={tone(match.forward)}>
                {percent(match.forward)}
                <small>새 차트 ›</small>
              </span>
            </Button>
          )
        })}
      </div>
    </>
  )
}

function useDemoPatterns(query: Query | null) {
  const [result, setResult] = useState<{ query: Query; data?: Match[]; error?: string }>()
  useEffect(() => {
    if (!query) return
    const worker = new Worker(new URL('./patterns.worker.ts', import.meta.url), { type: 'module' })
    worker.onmessage = (e: MessageEvent<Match[]>) => setResult({ query, data: e.data })
    worker.onerror = () => setResult({ query, error: '검색 작업을 시작하지 못했어요.' })
    worker.postMessage(query)
    return () => worker.terminate()
  }, [query])
  return result?.query === query ? result : undefined
}

export function PatternSearch(props: Props) {
  const { chart, range } = props
  const [all, setAll] = useState(false)
  const [weight, setWeight] = useState(25)
  const [horizon, setHorizon] = useState(5)
  const short = range[1] - range[0] < 4
  const {
    stock,
    interval,
    display: { adjusted, unified },
  } = chart
  const single = live && usesToss(interval, chart.display)
  const bars = marketBars(stock, interval, chart.display, chart.minutePeriod)
  const payload = useMemo(
    () =>
      live && !short
        ? {
            selection: selection(
              stock.code,
              interval,
              range,
              { adjusted, unified },
              chart.minutePeriod,
              bars,
            ),
            all: all && !single,
            horizon,
            volumeWeight: weight / 100,
          }
        : null,
    [
      short,
      stock.code,
      interval,
      range,
      all,
      horizon,
      weight,
      single,
      bars,
      adjusted,
      unified,
      chart.minutePeriod,
    ],
  )
  const query = useMemo<Query | null>(
    () =>
      live || short
        ? null
        : {
            code: stock.code,
            interval,
            adjusted,
            range,
            all,
            horizon,
            volumeWeight: weight / 100,
          },
    [stock.code, interval, adjusted, range, all, horizon, weight, short],
  )
  const remote = useAnalysis<Match[]>('patterns', payload)
  const demo = useDemoPatterns(query)
  const response = live ? remote : demo
  const rows = response?.data
  const error = response?.error
  if (short)
    return <small>5개 이상의 봉을 선택하면 유사한 가격과 거래량 흐름을 찾을 수 있어요.</small>
  return (
    <FormStack>
      <div className="row wrap">
        <Select
          aria-label="패턴 검색 범위"
          value={all ? 'all' : 'one'}
          onChange={(e) => setAll(e.target.value === 'all')}
        >
          <option value="one">현재 종목</option>
          {!single && <option value="all">전체 {listings.length}종목</option>}
        </Select>
        <label className="row">
          거래량 비중
          <Select value={weight} onChange={(e) => setWeight(Number(e.target.value))}>
            {[0, 25, 50, 75, 100].map((n) => (
              <option key={n} value={n}>
                {n}%
              </option>
            ))}
          </Select>
        </label>
        <label className="row">
          이후
          <Select value={horizon} onChange={(e) => setHorizon(Number(e.target.value))}>
            {[1, 5, 10, 20, 60].map((n) => (
              <option key={n} value={n}>
                {n}봉
              </option>
            ))}
          </Select>
        </label>
      </div>
      <small>
        선택 구간 시작 전까지 이후 수익률이 확인된 사례를 찾아요.{' '}
        {single && '전 종목 검색은 KRX 원주가의 일·주·월봉에서 사용할 수 있어요. '}
        {live && all && '현재 종목 목록을 기준으로 검색해 상장폐지된 종목은 제외돼요.'} 같은
        종목에서 겹치는 구간을 제외하고 양의 점수 상위 30건을 표시해요.
      </small>
      {error ? (
        <small role="alert" className="up">
          {error}
        </small>
      ) : rows ? (
        <Results {...props} rows={rows} horizon={horizon} />
      ) : (
        <small role="status">과거 구간을 비교하고 있어요…</small>
      )}
    </FormStack>
  )
}
