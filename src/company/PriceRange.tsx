import { useState } from 'react'
import { Button, Segmented } from '@/ui'
import { day, percent, tone, won } from '../market/format.ts'
import type { Bar } from '../market/series.ts'
import { priceRange, rangeWindows, type RangeWindow } from './priceRange.ts'

export type RangeTarget = '구간 고가' | '구간 저가'
export function PriceRange({
  daily,
  through,
  open,
}: {
  daily: readonly Bar[]
  through: number
  open: (time: number, kind: RangeTarget) => void
}) {
  const [period, setPeriod] = useState<RangeWindow>('52주')
  const range = priceRange(daily, through, period)
  return (
    <section className="company-range" aria-label="가격 범위">
      <div className="row wrap">
        <b>가격 범위</b>
        <Segmented
          label="가격 범위 기간"
          options={rangeWindows}
          value={period}
          onChange={setPeriod}
        />
      </div>
      {range ? (
        <>
          <small>
            {day(range.first.time)} – {day(range.last.time)} · {range.count}개 일봉
            {range.partial && ' · 저장된 구간만 표시'}
          </small>
          {range.last.time !== through && (
            <small className="range-warning">
              기준일에 유효한 일봉이 없어 {day(range.last.time)} 종가를 사용했어요.
            </small>
          )}
          <div className="row wrap">
            <span>
              종가 <b>{won(range.last.close)}</b>
            </span>
            <span className="push">
              {range.position === null
                ? '고가와 저가가 같아요'
                : '저가에서 고가까지 ' + range.position.toFixed(1) + '% 지점'}
            </span>
          </div>
          {range.position !== null && (
            <div className="price-range" aria-hidden="true">
              <i style={{ left: range.position + '%' }} />
            </div>
          )}
          <div className="range-extremes">
            {(['저가', '고가'] as const).map((label) => {
              const low = label === '저가'
              const value = low ? range.low.low : range.high.high
              const time = low ? range.low.time : range.high.time
              const gap = low ? range.fromLow : range.fromHigh
              return (
                <div key={label}>
                  <span>
                    {label} <b>{won(value)}</b>
                  </span>
                  <span>
                    {label} 대비 <b className={tone(gap)}>{percent(gap)}</b>
                  </span>
                  <Button
                    icon="chart"
                    size="sm"
                    aria-label={label + ' 일봉 열기 ' + day(time)}
                    onClick={() => open(time, low ? '구간 저가' : '구간 고가')}
                  >
                    {day(time)}
                  </Button>
                </div>
              )
            })}
          </div>
          {range.changes.length ? (
            <small className="range-warning">
              직전 일봉 종가와 등락 기준가가 다른 날이 {range.changes.length}개 있어요. 원주가
              범위에 가격 단위의 변화가 포함될 수 있어요.
            </small>
          ) : (
            <small>KRX 원주가 · 분할·병합 등으로 가격이 크게 바뀔 수 있어요.</small>
          )}
        </>
      ) : (
        <small>이 기간에 유효한 일봉이 없어요.</small>
      )}
    </section>
  )
}
