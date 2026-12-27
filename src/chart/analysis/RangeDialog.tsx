import { drawdowns } from './drawdown.ts'
import { DrawdownChart } from './DrawdownChart.tsx'
import { PeriodPicker } from './PeriodPicker.tsx'
import { PatternSearch } from './PatternSearch.tsx'
import type { Match } from './patterns.ts'
import { useState, useMemo } from 'react'
import { Backtest } from './Backtest.tsx'
import type { Fill } from './backtest.ts'
import type { ChartEvent } from '../events/events.ts'
import { EventList } from '../events/EventViews.tsx'
import { day, dateTime, number, percent, tone, won } from '../../market/format.ts'
import { filingArchives, sourceLabel } from '../../market/data.ts'
import { marketBars } from '../../market/history.ts'
import type { StockData } from '../../market/useData.ts'
import { barEnd, referenceChanges, isIntraday, usesToss, type Bar } from '../../market/series.ts'
import { Button, Checkbox, FormStack, Segmented, Dialog, Icon, download } from '@/ui'
import type { ChartState, RangeMarker } from '../model.ts'
import { barIndex } from '../geometry.ts'
import { statistics, csvBlob, rangeDetails, tradingSpan, type Period } from './stats.ts'
import './analysis.css'

import { Metrics } from './Metrics.tsx'
function exchange({ stock, interval, display }: ChartState) {
  if (!stock.quote) return '예시'
  return usesToss(interval, display) ? '토스 통합' : 'KRX'
}
function Summary({
  raw,
  bars,
  chart,
  highlight,
  close,
}: Pick<Props, 'bars' | 'chart' | 'highlight' | 'close'> & { raw: readonly Bar[] }) {
  const { interval } = chart
  const track = useMemo(() => drawdowns(bars), [bars])
  const info = useMemo(() => statistics(bars, track), [bars, track])
  const extra = useMemo(() => rangeDetails(bars, raw), [bars, raw])
  if (!info || !extra) return null
  function extreme(key: 'high' | 'low', { bar, time }: { bar: Bar; time: number | undefined }) {
    const kind = key === 'high' ? '구간 고가' : '구간 저가'
    const format = (t: number) => dateTime(t, interval)
    return (
      <>
        {won(bar[key])}
        {time === undefined ? (
          <small className="extreme-period">
            {format(bar.time)}
            {bar.endTime ? ' – ' + format(barEnd(bar)) : ' 시작 봉'}
          </small>
        ) : (
          <Button
            className="extreme-period"
            variant="secondary"
            size="sm"
            icon="chart"
            aria-label={kind + ' ' + format(time) + ' 차트로 이동'}
            onClick={() => {
              highlight(time, kind)
              close()
            }}
          >
            {format(time)}
          </Button>
        )}
      </>
    )
  }
  return (
    <FormStack>
      <Metrics
        rows={[
          ['누적 수익률', percent(info.profit), tone(info.profit)],
          ['최대 상승폭', percent(info.rally), 'up'],
          ['최대 낙폭 (MDD)', percent(info.mdd), 'down'],
          ['봉별 변동성', info.volatility.toFixed(2) + '%'],
        ]}
      />
      <DrawdownChart
        bars={bars}
        interval={interval}
        track={track}
        open={(time, kind) => {
          highlight(time, kind)
          close()
        }}
      />
      <Metrics
        rows={[
          ['첫 시가', won(info.open)],
          ['마지막 종가', won(info.close)],
          ['최고가', extreme('high', extra.high)],
          ['최저가', extreme('low', extra.low)],
          ['상승 / 하락 / 보합', info.up + ' / ' + info.down + ' / ' + info.flat],
          ['평균 상승률', info.up ? percent(info.meanUp) : '—', 'up'],
          ['평균 하락률', info.down ? percent(info.meanDown) : '—', 'down'],
          ['평균 거래량', number(info.volume) + '주'],
        ]}
      />
      <Metrics
        className="analysis-totals"
        rows={[
          ['누적 거래량 · ' + exchange(chart), number(extra.volume) + '주'],
          ['누적 거래대금 · KRX', extra.amount == null ? '—' : won(extra.amount)],
        ]}
      />
      <small>
        첫 봉 시가부터 종가를 차례로 비교해요. 최대 상승폭과 낙폭은 이전 저점과 고점 대비 종가
        변화이고, 변동성은 봉별 수익률의 표준편차예요. 같은 고가·저가는 처음 기록한 날로 이동해요.
        {extra.amount == null && ' KRX 거래대금은 모든 봉에 자료가 있을 때만 표시해요.'}
      </small>
    </FormStack>
  )
}

type Props = {
  highlight: (time: number, kind: RangeMarker) => void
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
function capture(chart: ChartState, bars: readonly Bar[]) {
  const { interval, stock, display, minutePeriod } = chart
  return {
    bars,
    raw: marketBars(stock, isIntraday(interval) ? '1분' : '일', display, minutePeriod),
  }
}

export function RangeDialog({
  highlight,
  testFirst,
  chart,
  bars: latest,
  range: initial,
  close,
  mark,
  events,
  data,
  note,
  locate,
}: Props) {
  // 분석·CSV·검증 요청은 동일한 봉을 사용한다. 다른 탭과 백그라운드 시세는 계속 갱신된다.
  const [snapshot, setSnapshot] = useState(() => capture(chart, latest))
  const { bars, raw } = snapshot
  const [exportFailed, setExportFailed] = useState(false)
  const [extended, setExtended] = useState(false)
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
    isIntraday(chart.interval) ? selected : raw,
  )
  const changes =
    !chart.display.adjusted && !isIntraday(chart.interval)
      ? referenceChanges(raw, first.time, through)
      : []
  const format = (time: number) => dateTime(time, chart.interval)
  const basis = sourceLabel(chart.interval, chart.display, chart.stock)
  return (
    <Dialog title={chart.stock.name + ' 구간 분석'} close={close} wide>
      <FormStack>
        {bars !== latest && (
          <div className="row wrap" role="status">
            <small>차트가 갱신됐어요. 분석과 CSV는 이전 시세를 유지하고 있어요.</small>
            <Button
              variant="secondary"
              onClick={() => {
                setSnapshot(capture(chart, latest))
                setRange([
                  barIndex(latest, first.time),
                  b === bars.length - 1 ? latest.length - 1 : barIndex(latest, last.time),
                ])
              }}
            >
              새 시세 반영
            </Button>
          </div>
        )}
        <div className="row wrap">
          <b>
            {format(first.time)} – {format(through)}
          </b>
          <small>
            {chart.interval}봉 {selected.length}개 · {number(days)}거래일 · {basis}
          </small>
          <PeriodPicker
            key={a + '-' + b}
            range={range}
            interval={chart.interval}
            bars={bars}
            apply={setRange}
          />
          <div className="row push">
            <Checkbox
              label="확장 CSV"
              checked={extended}
              onChange={(e) => setExtended(e.target.checked)}
            />
            <Button
              onClick={() => {
                setExportFailed(false)
                const filename =
                  [
                    chart.stock.name,
                    chart.interval + '봉',
                    basis,
                    format(first.time),
                    format(through),
                  ]
                    .join('_')
                    .replaceAll(':', '-') + '.csv'
                void csvBlob(
                  selected,
                  extended
                    ? {
                        interval: chart.interval,
                        source: exchange(chart),
                        adjusted: chart.display.adjusted,
                      }
                    : undefined,
                )
                  .then((blob) => download(blob, filename))
                  .catch(() => setExportFailed(true))
              }}
            >
              <Icon name="down" />
              CSV 저장
            </Button>
          </div>
        </div>
        {extended && (
          <small>
            주기·시세 출처·수정 여부·마지막 포함 일시와 KRX 거래대금·시가총액·상장주식 수를
            추가해요. 없는 값은 비워 둬요.
          </small>
        )}
        {exportFailed && <small role="alert">CSV를 저장하지 못했어요. 다시 시도하세요.</small>}
        {chart.display.type === '하이킨 아시' && (
          <small>분석과 CSV에는 하이킨 아시로 변환하기 전의 시세를 사용해요.</small>
        )}
        {changes.length ? (
          <details className="basis-alert">
            <summary>
              등락 기준가와 직전 일봉 종가가 다른 날 {changes.length}개 · 원주가 통계와 백테스트에
              영향을 줄 수 있어요.
            </summary>
            {changes.map((r) => (
              <div key={r.time}>
                {day(r.time)} · 직전 일봉 종가 {won(r.previous)} → 등락 기준가 {won(r.base)}
              </div>
            ))}
            <small>
              주식 분할·병합이나 거래 공백 등을 확인하세요. 이 구간의 분석은 실제 표시된 원주가를
              사용해요.
            </small>
          </details>
        ) : (
          !chart.display.adjusted && (
            <small>원주가에서는 주식 분할과 배당락에 따른 가격 변화도 수익률에 포함돼요.</small>
          )
        )}
        <Segmented
          label="구간 분석 항목"
          options={['통계', '백테스트', '유사 패턴', '관련 뉴스·공시']}
          value={tab}
          onChange={setTab}
          renderLabel={(key) => (chart.stock.quote && key === '관련 뉴스·공시' ? '관련 공시' : key)}
        >
          <Button
            className="push"
            onClick={() => {
              note(first.time, through)
              close()
            }}
          >
            <Icon name="pen" size={14} />
            리서치 노트
          </Button>
        </Segmented>
        {tab === '통계' && (
          <Summary
            key={a + '-' + b}
            bars={selected}
            raw={raw}
            chart={chart}
            highlight={highlight}
            close={close}
          />
        )}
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
        {tab === '유사 패턴' && (
          <PatternSearch chart={chart} bars={bars} range={range} locate={locate} />
        )}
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
      </FormStack>
    </Dialog>
  )
}
