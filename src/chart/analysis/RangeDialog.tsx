import { PeriodPicker } from './PeriodPicker.tsx'
import { PatternSearch } from './PatternSearch.tsx'
import type { Match } from './patterns.ts'
import { useState, useMemo } from 'react'
import { Backtest } from './Backtest.tsx'
import type { Fill } from './backtest.ts'
import type { ChartEvent } from '../events/events.ts'
import { EventList } from '../events/EventViews.tsx'
import { clock, day, number, percent, tone, won } from '../../market/format.ts'
import { filingArchives, sourceLabel } from '../../market/data.ts'
import { marketBars } from '../../market/history.ts'
import type { StockData } from '../../market/useData.ts'
import { isIntraday, type Bar } from '../../market/series.ts'
import { Dialog } from '../../ui/Dialog.tsx'
import { Icon } from '../../ui/Icon.tsx'
import type { ChartState } from '../model.ts'
import { download } from '../export.ts'
import { statistics, csvBlob, tradingSpan, type Period } from './stats.ts'
import './analysis.css'

import { Metrics } from './Metrics.tsx'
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
          ['첫 시가', won(info.open)],
          ['마지막 종가', won(info.close)],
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

type Props = {
  testFirst: boolean
  locate: (m: Match) => void
  events: readonly ChartEvent[]
  data: StockData
  mark: (fills: Fill[]) => void
  note: (a: number, b: number) => void
  chart: ChartState
  bars: readonly Bar[]
  range: Period
  close: () => void
}
export function RangeDialog({
  testFirst,
  chart,
  bars,
  range: initial,
  close,
  mark,
  events,
  data,
  note,
  locate,
}: Props) {
  const [exportFailed, setExportFailed] = useState(false)
  const [tab, setTab] = useState(testFirst ? '백테스트' : '통계')
  const [range, setRange] = useState(initial)
  const [a, b] = range
  const selected = useMemo(() => bars.slice(a, b + 1), [bars, a, b])
  const first = selected[0],
    last = selected.at(-1)
  if (!first || !last) return null
  const { days, through } = tradingSpan(
    first,
    last,
    chart.interval,
    isIntraday(chart.interval) ? selected : marketBars(chart.stock, '일', chart.display),
  )
  const format = (time: number) => day(time) + (isIntraday(chart.interval) ? ' ' + clock(time) : '')
  return (
    <Dialog title={chart.stock.name + ' 구간 분석'} close={close} wide>
      <div className="form-stack">
        <div className="row wrap">
          <b>
            {format(first.time)} – {format(through)}
          </b>
          <small>
            {chart.interval}봉 {selected.length}개 · {number(days)}거래일 ·{' '}
            {chart.stock.quote
              ? sourceLabel(chart.interval, chart.display)
              : chart.display.adjusted
                ? '수정주가'
                : '원주가'}
          </small>
          <PeriodPicker
            key={a + '-' + b}
            range={range}
            interval={chart.interval}
            bars={bars}
            apply={setRange}
          />
          <button
            className="push"
            onClick={() => {
              setExportFailed(false)
              const filename =
                chart.stock.name + '_' + day(first.time) + '_' + day(through) + '.csv'
              void csvBlob(selected)
                .then((blob) => download(blob, filename))
                .catch(() => setExportFailed(true))
            }}
          >
            <Icon name="down" />
            CSV 저장
          </button>
        </div>
        {exportFailed && <small role="alert">CSV를 저장하지 못했어요. 다시 시도하세요.</small>}
        {chart.display.type === '하이킨 아시' && (
          <small>분석과 CSV에는 하이킨 아시로 변환하기 전의 시세를 사용해요.</small>
        )}
        {!chart.display.adjusted && (
          <small>원주가에서는 주식 분할과 배당락에 따른 가격 변화도 수익률에 포함돼요.</small>
        )}
        <div className="dialog-tabs">
          {['통계', '백테스트', '유사 패턴', '관련 뉴스·공시'].map((key) => (
            <button key={key} aria-pressed={tab === key} onClick={() => setTab(key)}>
              {chart.stock.quote && key === '관련 뉴스·공시' ? '관련 공시' : key}
            </button>
          ))}
          <button
            className="push"
            onClick={() => {
              note(first.time, through)
              close()
            }}
          >
            <Icon name="pen" size={14} />
            리서치 노트
          </button>
        </div>
        {tab === '통계' && <Summary bars={selected} />}
        <div hidden={tab !== '백테스트'}>
          <Backtest
            code={chart.stock.code}
            pricing={chart.display}
            minutePeriod={chart.minutePeriod}
            active={tab === '백테스트'}
            bars={bars}
            interval={chart.interval}
            range={range}
            mark={(fills) => {
              mark(fills)
              close()
            }}
          />
        </div>
        {tab === '유사 패턴' && <PatternSearch chart={chart} range={range} locate={locate} />}
        {tab === '관련 뉴스·공시' && (
          <EventList
            key={a + '-' + b}
            data={data}
            through={through}
            archives={
              chart.stock.quote ? filingArchives(chart.stock.code, first.time, through) : []
            }
            items={events.filter(
              (v) => v.index >= a && v.index <= b && !['매수', '매도', '노트'].includes(v.kind),
            )}
          />
        )}
      </div>
    </Dialog>
  )
}
