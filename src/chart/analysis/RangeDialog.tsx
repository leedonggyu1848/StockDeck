import { clock, day, number, percent, tone, won } from '../../market/format.ts'
import { isIntraday, type Bar } from '../../market/series.ts'
import { Dialog } from '../../ui/Dialog.tsx'
import { Icon } from '../../ui/Icon.tsx'
import type { ChartState } from '../model.ts'
import { download } from '../export.ts'
import { statistics, priceCsv, type Period } from './stats.ts'
import './analysis.css'

export function Metrics({ rows }: { rows: readonly (readonly [string, string, string?])[] }) {
  return (
    <dl className="analysis-grid">
      {rows.map(([title, value, cls]) => (
        <div key={title}>
          <dt>{title}</dt>
          <dd className={cls}>{value}</dd>
        </div>
      ))}
    </dl>
  )
}

export function Summary({ bars }: { bars: readonly Bar[] }) {
  const info = statistics(bars)
  if (!info) return null
  return (
    <div className="form-stack">
      <Metrics
        rows={[
          ['누적 수익률', percent(info.profit), tone(info.profit)],
          ['최대 상승폭', percent(info.rally), 'up'],
          ['최대 낙폭 (MDD)', percent(info.mdd), 'down'],
          ['봉별 변동성', info.volatility.toFixed(2) + '%'],
          ['최고가', won(info.high)],
          ['최저가', won(info.low)],
          ['상승 / 하락 / 보합', info.up + ' / ' + info.down + ' / ' + info.flat],
          ['평균 상승률', info.up ? percent(info.meanUp) : '—', 'up'],
          ['평균 하락률', info.down ? percent(info.meanDown) : '—', 'down'],
          ['평균 거래량', number(info.volume) + '주'],
        ]}
      />
      <small>
        첫 봉 시가부터 종가를 차례로 비교해요. 최대 상승폭과 낙폭은 이전 저점과 고점 대비 종가
        변화이고, 변동성은 봉별 수익률의 표준편차예요.
      </small>
    </div>
  )
}

type Props = { chart: ChartState; bars: readonly Bar[]; range: Period; close: () => void }
export function RangeDialog({ chart, bars, range, close }: Props) {
  const [a, b] = range
  const selected = bars.slice(a, b + 1)
  const first = selected[0],
    last = selected.at(-1)
  if (!first || !last) return null
  const format = (time: number) => day(time) + (isIntraday(chart.interval) ? ' ' + clock(time) : '')
  return (
    <Dialog title={chart.stock.name + ' 구간 분석'} close={close} wide>
      <div className="form-stack">
        <div className="row wrap">
          <b>
            {format(first.time)} – {format(last.time)}
          </b>
          <small>
            {chart.interval}봉 {selected.length}개 ·{' '}
            {chart.display.adjusted ? '수정주가' : '원주가'}
          </small>
          <button
            className="push"
            onClick={() =>
              download(
                new Blob([priceCsv(selected)], { type: 'text/csv;charset=utf-8' }),
                chart.stock.name + '_' + day(first.time) + '_' + day(last.time) + '.csv',
              )
            }
          >
            <Icon name="down" />
            CSV 저장
          </button>
        </div>
        <Summary bars={selected} />
      </div>
    </Dialog>
  )
}
