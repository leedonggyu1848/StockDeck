import { useMemo, useState } from 'react'
import { IconButton, Segmented, Select } from '@/ui'
import type { Listing } from './catalog.ts'
import type { MarketContext } from './context.ts'
import { currentPeriod } from './connectionState.ts'
import { CsvButton } from './CsvButton.tsx'
import { directionChanges, type DirectionChanges } from './directionChanges.ts'
import { directionCsv } from './directionExport.ts'
import { DirectionList } from './DirectionList.tsx'
import { DirectionMatrix } from './DirectionMatrix.tsx'
import { day, number } from './format.ts'
import { Notice } from './Notice.tsx'
import type { Market } from './rankings.ts'
import { resource } from './resource.ts'
import { loadDay } from './sessions.ts'
import { markets } from './stockList.ts'
import { useResource } from './useData.ts'
import './directions.css'

export type DirectionProps = {
  context: MarketContext
  stocks: readonly Listing[]
  time: number
  market: Market
  chart: (stock: Listing, time: number) => void
}

function Results({
  data,
  chart,
  calculated,
}: Pick<DirectionProps, 'chart'> & { data: DirectionChanges; calculated: boolean }) {
  const [selected, setSelected] = useState<DirectionChanges['cells'][number] | null>(null)
  const defaultCell =
    data.cells.find((c) => c.from === '하락' && c.to === '상승' && c.count) ??
    data.cells.find((c) => c.count)
  const active =
    data.cells.find((c) => c.count && c.from === selected?.from && c.to === selected?.to) ??
    defaultCell
  return (
    <>
      <div className="row wrap direction-caption">
        <b>
          {data.market} 공통 {number(data.rows.length)}종목
        </b>
        <small>
          하루만 집계된 종목 제외 · 전일 {number(data.onlyBefore)}종목 · 기준일{' '}
          {number(data.onlyAfter)}종목
        </small>
        <div className="push">
          <CsvButton
            label="이틀 등락 비교"
            filename={['StockDeck', data.market, day(data.time), '이틀등락.csv'].join('-')}
            title="공통 종목 전체의 두 날짜별 이름·시장·등락률·거래대금을 저장해요."
            disabled={!active}
            contents={() => directionCsv(data, calculated)}
          />
        </div>
      </div>
      {active ? (
        <div className="direction-main">
          <div>
            <DirectionMatrix data={data} active={active} select={setSelected} />
          </div>
          <DirectionList key={active.from + active.to} data={data} active={active} chart={chart} />
        </div>
      ) : (
        <p role="status">두 날짜 모두 등락률이 있는 거래 종목이 없어요.</p>
      )}
      <small>
        양일 모두 선택한 시장에서 거래되고 등락률이 있는 종목만 코드로 짝지어요. 목록의
        검색·관심·수치 조건은 적용하지 않아요.{' '}
        {calculated
          ? '두 날짜 모두 종가와 전일 대비 금액으로 등락률을 계산해요.'
          : '전일은 종가와 전일 대비 금액으로 계산하고 기준일은 공표 등락률을 써요.'}{' '}
        CSV에는 공통 종목 전체를 담아요.
      </small>
    </>
  )
}

export default function DirectionSheet({ context, stocks, time, market, chart }: DirectionProps) {
  const { days } = context
  const [offset, setOffset] = useState(() => days.indexOf(time))
  const [scope, setScope] = useState(market)
  const end = days[offset]!,
    base = days[offset + 1]!
  // 과거 저장소에 공표 등락률이 통째로 없는 경우에만 기준일도 종가·전일 대비로 계산한다.
  const legacy = end === currentPeriod().latest && !stocks.some((s) => s.quote?.rate != null)
  const source = useMemo(
    () =>
      resource(async () => {
        const [before, after] = await Promise.all([
          loadDay(base),
          end === context.days[0] && !legacy ? stocks : loadDay(end),
        ])
        return markets.map((m) => directionChanges(context, m, end, before, after))
      }),
    [context, base, end, legacy, stocks],
  )
  const state = useResource(source, true)
  const data = state.data?.find((d) => d.market === scope)
  return (
    <section className="directions" aria-label="연속 거래일 방향 비교">
      <div className="row wrap direction-toolbar">
        <div className="row">
          <IconButton
            className="direction-prev"
            icon="forward"
            label="이전 두 거래일"
            disabled={offset + 2 >= days.length}
            onClick={() => setOffset(offset + 1)}
          />
          <Select
            variant="compact"
            aria-label="이틀 비교 날짜"
            value={offset}
            onChange={(e) => setOffset(Number(e.target.value))}
          >
            {days.slice(0, -1).map((t, i) => (
              <option key={t} value={i}>
                {day(days[i + 1]!)} → {day(t)}
              </option>
            ))}
          </Select>
          <IconButton
            icon="forward"
            label="다음 두 거래일"
            disabled={offset === 0}
            onClick={() => setOffset(offset - 1)}
          />
        </div>
        <Segmented label="이틀 비교 시장" options={markets} value={scope} onChange={setScope} />
      </div>
      <Notice source={day(end) + ' 이틀 시세'} state={state} />
      {data && !state.error && (
        <Results
          key={data.time + scope}
          data={data}
          chart={chart}
          calculated={legacy || end !== currentPeriod().latest}
        />
      )}
    </section>
  )
}
