import type { Bar, Interval } from '../market/series.ts'
import type { Listing } from '../market/catalog.ts'
import { number, percent, tone, volume, won } from '../market/format.ts'
import { Mark } from '../ui/StockSearch.tsx'
import type { Geometry } from './geometry.ts'
import { studyColors } from './paint.ts'

type Props = {
  g: Geometry
  stock: Listing
  bars: readonly Bar[]
  index: number
  interval: Interval
}
export function Legend({ g, stock, bars, index, interval }: Props) {
  const bar = bars[index]
  if (!bar) return null
  const previous = bars[index - 1]?.close ?? bar.open
  const delta = bar.close - previous
  return (
    <>
      <div className="chart-legend">
        <div className="row">
          <Mark stock={stock} />
          <strong>{stock.name}</strong>
          <small>
            {interval}봉 · {stock.market}
          </small>
          <b>{won(bar.close)}</b>
          <span className={tone(delta)}>{percent((delta / previous) * 100)}</span>
        </div>
        <div className="row ohlc">
          {(['open', 'high', 'low', 'close'] as const).map((key, i) => (
            <span key={key}>
              {['시', '고', '저', '종'][i]} <b className={tone(delta)}>{number(bar[key])}</b>
            </span>
          ))}
        </div>
        <div className="row overlay-labels">
          {g.overlays.map((study) => (
            <span className="row" key={study.key}>
              {study.key.toUpperCase()}
              {study.periods.map((n, i) => (
                <b key={i} style={{ color: studyColors(study)[i] ?? study.color }}>
                  {n}
                </b>
              ))}
            </span>
          ))}
        </div>
      </div>
      {g.bands.map(({ top, height, values: s }) => {
        const value = s.lines[0]?.[index]
        const signal = s.lines[1]?.[index]
        return (
          <div className="band-label row" key={s.key} style={{ top: top + (height < 70 ? 1 : 7) }}>
            {s.key === 'vol' ? '거래량' : s.key.toUpperCase()} {s.periods.join(' ')}
            {s.key === 'vol' ? (
              <b className={tone(bar.close - bar.open)}>{volume(bar.volume)}주</b>
            ) : (
              <>
                <b style={{ color: s.color }}>{value?.toFixed(2) ?? '—'}</b>
                {signal != null && <b style={{ color: 'var(--gold)' }}>{signal.toFixed(2)}</b>}
              </>
            )}
          </div>
        )
      })}
    </>
  )
}
