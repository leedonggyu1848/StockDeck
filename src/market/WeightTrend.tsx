import { movePoint } from '../ui/movePoint.ts'
import { impactText } from './impactReading.ts'
import { useMemo, useState } from 'react'
import { Button, Dialog, Segmented } from '@/ui'
import type { Listing } from './catalog.ts'
import { contributions, type Contributions } from './contributions.ts'
import ContributionSheet from './ContributionSheet.tsx'
import { CsvButton } from './CsvButton.tsx'
import { averageCsv } from './contributionExport.ts'
import { day, number, tone } from './format.ts'
import { HistoryGap, Notice } from './Notice.tsx'
import { resource } from './resource.ts'
import { loadDay } from './sessions.ts'
import { markets } from './stockList.ts'
import type { Market } from './rankings.ts'
import { useResource } from './useData.ts'
import {
  sameWeights,
  weightHistory,
  weightSource,
  type WeightDay,
  type WeightSeries,
} from './weightHistory.ts'
import { WeightChart } from './WeightChart.tsx'
import './weightTrend.css'

type Props = { current: Contributions; chart: (stock: Listing, time: number) => void }
type PickDay = (p: WeightDay) => void

function EarlierDay({
  current,
  chart,
  market,
  point,
}: Props & { market: Market; point: WeightDay }) {
  const same = current.time === point.time && current.market === market
  const state = useResource(
    useMemo(
      () =>
        resource(async () => {
          const { time, base } = point
          const [stocks, prior] = await Promise.all([loadDay(time), loadDay(base)])
          const data = contributions(stocks, prior, market, time, base)
          if (!sameWeights(point, data))
            throw Error('시세와 시장 집계가 달라요. 평균 추이를 다시 열어 보세요.')
          return data
        }),
      [market, point],
    ),
    !same,
  )
  const data = same ? current : state.data
  if (!data || state.error) return <Notice source={day(point.time) + ' 시세'} state={state} />
  if (!sameWeights(point, data))
    return <p role="alert">시세가 달라졌어요. 시장 화면을 새로고침하세요.</p>
  return <ContributionSheet data={data} chart={(stock) => chart(stock, point.time)} />
}

const filters = ['방향 다른 날', '차이 큰 날', '최근 순'] as const
function DayList({
  series,
  time,
  select,
}: {
  series: WeightSeries
  time: number
  select: PickDay
}) {
  const [filter, setFilter] = useState<(typeof filters)[number]>(
    series.opposite.length ? '방향 다른 날' : '차이 큰 날',
  )
  const entries =
    filter === '방향 다른 날'
      ? series.opposite
      : filter === '차이 큰 날'
        ? series.widest
        : series.rows.toReversed()
  const cursor = Math.max(
    0,
    entries.findIndex((r) => r.time === time),
  )
  return (
    <>
      <div className="row wrap">
        <b>하루 등락률</b>
        <Segmented label="거래일 정렬" options={filters} value={filter} onChange={setFilter} />
        <small className="push">{entries.length}일 · 날짜를 눌러 그래프에서 확인</small>
      </div>
      <div className="weight-days" key={filter} role="group" aria-label="일별 평균 등락률">
        <div className="weight-day" aria-hidden="true">
          <span>거래일</span>
          <span>시총 가중</span>
          <span>단순 평균</span>
          <span>차이 (%p)</span>
          <span>상승 / 대상</span>
        </div>
        {entries.map((r, i) => (
          <Button
            key={r.time}
            className="weight-day"
            aria-pressed={r.time === time}
            tabIndex={cursor === i ? 0 : -1}
            onKeyDown={(event) => movePoint(event, i, (j) => select(entries[j]!), 'list')}
            onClick={() => select(r)}
            aria-label={day(r.time) + ' 하루 평균 보기'}
            aria-description={
              '시총 가중 ' +
              textRate(r.weighted) +
              ', 단순 평균 ' +
              textRate(r.equal) +
              ', 차이 ' +
              textRate(r.gap) +
              'p'
            }
          >
            <span>{day(r.time)}</span>
            <span className={tone(r.weighted)}>{textRate(r.weighted)}</span>
            <span className={tone(r.equal)}>{textRate(r.equal)}</span>
            <b className={tone(r.gap)}>{textRate(r.gap, '')}</b>
            <span>
              {number(r.up)} / {number(r.count)}
            </span>
          </Button>
        ))}
        {!entries.length && <p>두 평균의 등락 방향이 서로 반대인 날이 없어요.</p>}
      </div>
    </>
  )
}

const textRate = (v: number, unit: '%' | '' = '%') => impactText(v, unit, 2)
function History({ series, ...props }: Props & { series: WeightSeries }) {
  const [detail, setDetail] = useState<WeightDay | null>(null)
  const [cursor, setCursor] = useState<{ time: number | null; pinned: boolean }>({
    time: null,
    pinned: false,
  })
  const time = cursor.time ?? series.last.time
  const select: PickDay = (point) => setCursor({ time: point.time, pinned: true })
  return (
    <>
      <div className="row wrap">
        <b>
          최근 {series.rows.length}거래일 중{' '}
          {series.opposite.length
            ? series.opposite.length + '일은 두 평균의 등락 방향이 달랐어요.'
            : '두 평균의 등락 방향이 달랐던 날은 없어요.'}
        </b>
        <Button size="sm" className="push" onClick={() => select(series.widest[0]!)}>
          하루 차이 최대 · {day(series.widest[0]!.time).slice(5)} {textRate(series.widest[0]!.gap)}p
        </Button>
      </div>
      <WeightChart
        series={series}
        time={time}
        pinned={cursor.pinned}
        choose={(t, pinned) => setCursor({ time: t, pinned })}
        open={setDetail}
      />
      <DayList series={series} time={time} select={select} />
      <small>
        금융위 KRX · 매일 당일 거래가 있고 같은 시장의 전일 시총과 등락 기준가가 있는 종목만
        사용해요. 전일 시총 비중을 적용한 평균에서 각 종목을 똑같이 반영한 단순 평균을 빼면 차이가
        나와요. 두 값 모두 공식 지수와 구분되는 자체 계산값이에요.
      </small>
      {detail && (
        <Dialog title="종목별 등락 기여도" wide close={() => setDetail(null)}>
          <EarlierDay {...props} market={series.market} point={detail} />
        </Dialog>
      )}
    </>
  )
}

export default function WeightTrend(props: Props) {
  const { market: initial, time } = props.current
  const [market, setMarket] = useState(initial)
  const [n, setN] = useState<20 | 60>(20)
  const source = useResource(
    useMemo(() => weightSource(time), [time]),
    true,
  )
  const result = useMemo(
    () => source.data && weightHistory(source.data, market, n),
    [market, n, source.data],
  )
  const series = result?.data
  return (
    <div className="weight-trend">
      <div className="row wrap weight-controls">
        <Segmented label="가중 평균 시장" options={markets} value={market} onChange={setMarket} />
        <div className="row" role="group" aria-label="평균 추이 기간">
          {([20, 60] as const).map((v) => (
            <Button size="sm" key={v} aria-pressed={n === v} onClick={() => setN(v)}>
              {v}일
            </Button>
          ))}
        </div>
        <small className="push">기준일 {day(time)}</small>
        {series && !source.error && (
          <CsvButton
            label="시장 평균 추이"
            disabled={false}
            title="표에서 고른 정렬과 관계없이 그래프에 사용한 모든 거래일의 하루·누적 평균을 저장해요."
            filename={
              'StockDeck-' + market + '-평균추이-' + series.rows.length + '일-' + day(time) + '.csv'
            }
            contents={() => averageCsv(series)}
          />
        )}
      </div>
      <Notice source="일별 시장 평균" state={source} />
      <HistoryGap data={source.data} period={n} />
      {!source.error &&
        result &&
        (series ? (
          <History key={market + n} {...props} series={series} />
        ) : (
          <p role="status">{result.issue}</p>
        ))}
    </div>
  )
}
