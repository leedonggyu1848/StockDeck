import { useMemo, useState } from 'react'
import { Button, Dialog, Segmented } from '@/ui'
import { currentPeriod } from './connectionState.ts'
import { CsvButton } from './CsvButton.tsx'
import { rangeChangeCsv } from './rangeChangeExport.ts'
import type { Listing } from './catalog.ts'
import { historySource, type MarketContext } from './context.ts'
import { day, number, signed } from './format.ts'
import { HistoryGap, Notice } from './Notice.tsx'
import { needsHistory, rangeText } from './numericFilters.ts'
import {
  changeGroups,
  changeScope,
  rangeChanges,
  type ChangeGroup,
  type RangeChanges,
} from './rangeChanges.ts'
import { RangeChangeList } from './RangeChangeList.tsx'
import type { Market } from './rankings.ts'
import { resource, type Resource } from './resource.ts'
import { loadDay } from './sessions.ts'
import type { ListOptions } from './stockList.ts'
import { useResource } from './useData.ts'
import './rangeComparison.css'

type Props = {
  source: Resource<MarketContext>
  market: Market
  time: number
  stocks: readonly Listing[]
  options: ListOptions
  codes: ReadonlySet<string>
  chart: (stock: Listing, time: number) => void
}

const periods = ['1일', '5일', '20일', '60일'] as const
function Totals({ data, previous, time }: { data: RangeChanges; previous: number; time: number }) {
  const { start, end, counts, heldBefore, heldAfter } = data
  const width = (value: number) => (100 * value) / Math.max(start, end, 1) + '%'
  const bar = (date: number, total: number, changed: '새로 충족' | '조건 이탈', held: number) => (
    <div className="range-total">
      <small>{day(date)}</small>
      <span aria-hidden="true">
        <i data-bucket="양일 충족" style={{ width: width(counts['양일 충족']) }} />
        <i data-bucket={changed} style={{ width: width(counts[changed]) }} />
        <i data-bucket="비교 보류" style={{ width: width(held) }} />
      </span>
      <b>{number(total)}종목</b>
    </div>
  )
  return (
    <div className="range-totals">
      <strong>{start === end ? '종목 수 동일' : signed(end - start) + '종목'}</strong>
      <div>
        {bar(previous, start, '조건 이탈', heldBefore)}
        {bar(time, end, '새로 충족', heldAfter)}
      </div>
    </div>
  )
}

function Breakdown({
  data,
  previous,
  time,
  chart,
}: Pick<Props, 'time' | 'chart'> & { data: RangeChanges; previous: number }) {
  const [selected, setSelected] = useState<ChangeGroup>('새로 충족')
  const group = data.counts[selected]
    ? selected
    : (changeGroups.find((g) => data.counts[g]) ?? selected)
  const rows = useMemo(() => data.rows.filter((r) => r.group === group), [data, group])
  return (
    <>
      <Totals data={data} previous={previous} time={time} />
      {data.rows.length > 0 ? (
        <>
          <div className="range-groups" role="group" aria-label="조건 변화 구분">
            {changeGroups.map((g) => (
              <Button
                key={g}
                aria-pressed={group === g}
                disabled={!data.counts[g]}
                onClick={() => setSelected(g)}
              >
                <i data-bucket={g} />
                {g}
                <b>{number(data.counts[g])}</b>
              </Button>
            ))}
          </div>
          {!!data.counts['비교 보류'] && (
            <small>
              비교 보류 중 이전에만 일치한 종목은 {number(data.heldBefore)}개, 기준일에만 일치한
              종목은 {number(data.heldAfter)}개예요. 시세나 판단 자료가 부족하거나 목록 범위가
              달라졌어요.
            </small>
          )}
          <RangeChangeList
            key={group}
            rows={rows}
            group={group}
            previous={previous}
            time={time}
            chart={chart}
          />
        </>
      ) : (
        <p role="status">두 날짜 모두 조건에 맞는 종목이 없어요.</p>
      )}
    </>
  )
}

function PreviousDay({
  previous,
  current,
  market,
  time,
  stocks,
  options,
  codes,
  chart,
}: Omit<Props, 'source'> & { previous: number; current: MarketContext }) {
  const historyNeeded = options.table === '기간 비교' || needsHistory(options.ranges)
  const old = useResource(
    useMemo(() => resource(() => loadDay(previous)), [previous]),
    true,
  )
  const context = useResource(
    useMemo(() => historySource(previous), [previous]),
    historyNeeded,
  )
  const data = useMemo(() => {
    if (!old.data || old.error || (historyNeeded && (!context.data || context.error))) return
    return rangeChanges(
      { time: previous, stocks: old.data, history: context.data },
      { time, stocks, history: current },
      market,
      options,
      codes,
    )
  }, [
    old.data,
    old.error,
    historyNeeded,
    context.data,
    context.error,
    previous,
    time,
    stocks,
    current,
    market,
    options,
    codes,
  ])
  return (
    <>
      <Notice source={day(previous) + ' 시세'} state={old} />
      {historyNeeded && (
        <>
          <Notice source={day(previous) + ' 이전 이력'} state={context} />
          <HistoryGap data={context.data} />
        </>
      )}
      {data && (
        <>
          <Breakdown data={data} previous={previous} time={time} chart={chart} />
          {!!data.rows.length && (
            <div className="row wrap">
              <small className="push">모든 구분 · {number(data.rows.length)}종목</small>
              <CsvButton
                label="전체 조건 변화"
                title="이전일과 기준일 중 한 번이라도 일치한 종목의 조건값과 판정을 모두 저장해요."
                disabled={false}
                filename={
                  'StockDeck-조건변화-' + market + '-' + day(previous) + '-' + day(time) + '.csv'
                }
                contents={() =>
                  rangeChangeCsv({
                    rows: data.rows,
                    market,
                    options,
                    previous,
                    time,
                    past: time !== currentPeriod().latest,
                  })
                }
              />
            </div>
          )}
        </>
      )}
    </>
  )
}

export function RangeComparison(props: Props) {
  const [show, setShow] = useState(false)
  const [period, setPeriod] = useState<(typeof periods)[number]>('1일')
  const { market, source, options, time } = props
  const current = useResource(source, show)
  const n = Number.parseInt(period)
  const previous = current.data?.days[n]
  return (
    <>
      <Button
        icon="time"
        size="sm"
        onClick={() => setShow(true)}
        aria-haspopup="dialog"
        title="어떤 종목이 새로 조건을 충족했는지 이전 거래일과 비교해요."
      >
        조건 변화
      </Button>
      {show && (
        <Dialog title="수치 조건 변화" wide close={() => setShow(false)}>
          <div className="range-comparison">
            <div className="row wrap">
              <b>
                {market} · {day(time)}
              </b>
              <div className="row push">
                <small>거래일 간격</small>
                <Segmented
                  label="거래일 간격"
                  options={periods}
                  value={period}
                  onChange={setPeriod}
                />
              </div>
            </div>
            <small>
              {[changeScope(options), ...options.ranges.map(rangeText)].filter(Boolean).join(' · ')}
            </small>
            <Notice source="저장된 거래일" state={current} />
            <HistoryGap data={current.data} period={n} />
            {current.data &&
              !current.error &&
              (previous && previous < time ? (
                <PreviousDay {...props} key={previous} current={current.data} previous={previous} />
              ) : (
                <p role="status">
                  기준일에서 {n}거래일 전까지 이어지는 기록이 없어요. 비교 간격을 줄이거나 더 최근
                  날짜를 선택하세요.
                </p>
              ))}
            <small>
              금융위 KRX · 같은 종목코드에 두 날짜의 시장·검색·목록 조건을 각각 적용해요. 중간
              날짜는 판정하지 않아요. 과거 시세의 당일 등락률은 종가와 전일 대비 금액으로 계산해요.
            </small>
          </div>
        </Dialog>
      )}
    </>
  )
}
