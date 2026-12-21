import { usePrices } from '../../market/useData.ts'
import { hasToss } from '../../market/data.ts'
import { live } from '../../market/mode.ts'
import { useMemo, useState } from 'react'
import { findListing, searchStocks } from '../../market/catalog.ts'
import { clock, day, percent, tone } from '../../market/format.ts'
import { isIntraday, kstOffset, type Bar } from '../../market/series.ts'
import { Dialog } from '../../ui/Dialog.tsx'
import { IconButton } from '../../ui/Icon.tsx'
import { barIndex, viewport } from '../geometry.ts'
import { isoDay } from '../ChartSettings.tsx'
import type { ChartState } from '../model.ts'
import {
  benchmark,
  compareMetrics,
  comparisons,
  markets,
  noCompare,
  type Compare,
} from './compare.ts'
import { Metrics } from './Metrics.tsx'

export function useComparisons(chart: ChartState, bars: readonly Bar[]) {
  const {
    stock,
    interval,
    display: { adjusted, unified, type },
    compare,
    minutePeriod,
  } = chart
  const useMarket = chart.studies.some(
    (s) => !s.hidden && ['relative', 'excess', 'correlation'].includes(s.key),
  )
  const active = useMemo(
    () => compare.codes.filter((code) => code !== stock.code),
    [compare.codes, stock.code],
  )
  const prices = usePrices(
    active,
    interval,
    { adjusted, unified },
    minutePeriod,
    useMarket ? stock.market : undefined,
  )
  const data = useMemo(() => {
    const source = { stock, interval, adjusted, unified, minutePeriod, ha: type === '하이킨 아시' }
    return active.map((code) => benchmark(code, source))
  }, [stock, active, interval, adjusted, unified, minutePeriod, type, prices.version, bars])
  const { count, offset } = viewport(chart, bars.length)
  const right = bars.length - 1 - offset
  const start = right + 1 - count
  let end = right
  let anchor = compare.anchor === null ? start : Math.min(end, barIndex(bars, compare.anchor))
  const ready = data.filter((row) => row.closes.some((v) => v !== null))
  if (ready.length) {
    // NXT 연장 거래와 KRX 지수처럼 거래 시간이 다른 경우 양 끝을 공통 봉으로 좁힌다.
    while (anchor < end && ready.some((row) => !row.closes[anchor])) anchor++
    while (end > anchor && ready.some((row) => !row.closes[end])) end--
  }
  const basePrice = bars[anchor]?.close ?? 1
  const lines = useMemo(() => comparisons(data, basePrice, anchor), [data, basePrice, anchor])
  const reference = useMemo(
    () =>
      data[0] ??
      (useMarket
        ? benchmark(stock.market, {
            stock,
            interval,
            adjusted,
            unified,
            minutePeriod,
            ha: type === '하이킨 아시',
          })
        : undefined),
    [data, useMarket, stock, interval, adjusted, unified, minutePeriod, type],
  )
  return { active, data, lines, anchor, basePrice, end, reference, prices }
}
type Props = {
  chart: ChartState
  bars: readonly Bar[]
  value: ReturnType<typeof useComparisons>
  change: (next: Compare) => void
  close: () => void
}
export function CompareDialog({ chart, bars, value, change, close }: Props) {
  const [query, set] = useState('')
  const { compare, stock } = chart
  const { anchor, end, lines, data, active } = value
  const first = bars[anchor]?.time ?? 0,
    last = bars[end]?.time ?? 0
  const intraday = isIntraday(chart.interval)
  const inputTime = (t: number) => isoDay(t) + (intraday ? 'T' + clock(t) : '')
  const prices = bars.map((b) => b.close)
  const main = compareMetrics(bars, prices, anchor, end)
  function toggle(code: string) {
    change({
      ...compare,
      codes: active.includes(code) ? active.filter((c) => c !== code) : [...active, code],
    })
  }
  return (
    <Dialog title={stock.name + ' 종목 비교'} close={close} wide>
      <div className="form-stack">
        <div className="row wrap">
          {markets
            .filter((code) => !live || code !== 'sector')
            .map((code) => (
              <button key={code} aria-pressed={active.includes(code)} onClick={() => toggle(code)}>
                {code === 'sector'
                  ? stock.sector + ' 업종'
                  : code + (live ? (hasToss ? ' 지수' : ' 동일가중') : '')}
              </button>
            ))}
          <button className="push" onClick={() => change(noCompare)}>
            비교 초기화
          </button>
        </div>
        <input
          aria-label="비교 종목 검색"
          type="search"
          placeholder="이름, 초성 또는 코드 검색"
          value={query}
          onChange={(e) => set(e.target.value)}
        />
        <div className="compare-picks">
          {searchStocks(query)
            .filter((s) => s !== stock)
            .slice(0, 40)
            .map((s) => (
              <button
                key={s.code}
                aria-pressed={active.includes(s.code)}
                onClick={() => toggle(s.code)}
              >
                {s.name}
              </button>
            ))}
        </div>
        {live && (
          <div className="row wrap">
            {active.map(
              (code) =>
                findListing(code) && (
                  <button key={code} aria-pressed="true" onClick={() => toggle(code)}>
                    {findListing(code)?.name} ×
                  </button>
                ),
            )}
            {value.prices.loading && <small>비교 시세를 불러오고 있어요…</small>}
            {value.prices.error && (
              <button onClick={value.prices.retry}>{value.prices.error} 다시 시도</button>
            )}
          </div>
        )}
        <div className="row wrap">
          <label className="row">
            기준일
            <input
              type={intraday ? 'datetime-local' : 'date'}
              min={inputTime(bars[0]?.time ?? 0)}
              max={inputTime(last)}
              value={inputTime(first)}
              onChange={(e) => {
                const anchor = e.target.valueAsNumber - (intraday ? kstOffset : 0)
                if (Number.isFinite(anchor) && anchor <= last) change({ ...compare, anchor })
              }}
            />
          </label>
          <button
            aria-pressed={compare.anchor === null}
            onClick={() => change({ ...compare, anchor: null })}
          >
            첫 표시 봉
          </button>
          <small className="push">
            {day(last)} {intraday && clock(last) + ' 봉'} 종가까지
          </small>
        </div>
        {main && (
          <Metrics
            rows={[
              [stock.name + ' 수익률', percent(main.profit), tone(main.profit)],
              ['구간 고점 대비', percent(main.drawdown)],
              ['20봉 평균 대비', main.deviation === null ? '—' : percent(main.deviation)],
            ]}
          />
        )}
        {lines.length > 0 && (
          <div className="compare-table">
            <table>
              <thead>
                <tr>
                  {[
                    '비교 대상',
                    '수익률',
                    '초과수익',
                    '상대강도',
                    '상관계수',
                    '고점 대비',
                    '20봉 평균 대비',
                    '',
                  ].map((t) => (
                    <th key={t}>{t}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {data.map((row, i) => {
                  const values = compareMetrics(bars, row.closes, anchor, end)
                  if (!values)
                    return (
                      <tr key={row.code}>
                        <td>{row.name}</td>
                        <td colSpan={7}>
                          {value.prices.loading
                            ? '시세를 불러오고 있어요…'
                            : '비교할 공통 거래일이 부족해요.'}
                        </td>
                      </tr>
                    )
                  const { other, strength, excess, correlation, drawdown, deviation } = values
                  return (
                    <tr key={row.code}>
                      <td style={{ color: lines[i]?.color }}>{row.name}</td>
                      <td>{percent(other)}</td>
                      <td className={tone(excess)}>{excess.toFixed(2)}%p</td>
                      <td>{strength.toFixed(2)}</td>
                      <td>{end - anchor < 2 ? '—' : correlation.toFixed(2)}</td>
                      <td>{percent(drawdown)}</td>
                      <td>{deviation === null ? '—' : percent(deviation)}</td>
                      <td>
                        <IconButton
                          size={13}
                          icon="close"
                          label={row.name + ' 비교 해제'}
                          onClick={() => toggle(row.code)}
                        />
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
        <small>
          비교 중에는 기준일 종가를 0%로 맞춰요. 초과수익은 {stock.name} 수익률에서 비교 대상
          수익률을 뺀 값이고 상대강도는 두 누적 성장률의 비율에 100을 곱한 값이에요. 상관계수는 봉별
          수익률 기준이에요.
        </small>
        <small>
          {live
            ? hasToss
              ? '코스피·코스닥은 토스증권의 시장 지수예요. 장전·장후처럼 지수가 없는 시각은 비교선에서 비워요.'
              : '동일가중은 매일 거래된 종목의 등락률을 평균해 누적한 자체 계산값으로, 공식 지수와 달라요. 기준일에 시세가 없으면 다음 공통 거래일을 사용해요.'
            : '지수는 목데이터 종목을 동일 비중으로 합산한 모의 지수예요.'}{' '}
          비교 보조지표는{' '}
          {data[0]?.name ?? stock.market + (live ? (hasToss ? ' 지수' : ' 동일가중') : '')} 기준으로
          계산해요.
        </small>
        <div className="form-actions">
          <button className="primary" onClick={close}>
            차트 보기
          </button>
        </div>
      </div>
    </Dialog>
  )
}
