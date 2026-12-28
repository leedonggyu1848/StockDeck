import { lazy, Suspense, useMemo, useState, type ReactNode } from 'react'
import { Button, Segmented } from '@/ui'
import { findListing, listings, type Listing } from './catalog.ts'
import { bands, breadth, limits } from './breadth.ts'
import { compactWon, day, number, percent, tone, won } from './format.ts'
import { sampleEnd } from './mock.ts'
import { live } from './mode.ts'
import type { Market } from './rankings.ts'
import { needsHistory } from './numericFilters.ts'
import { RangeButton } from './RangeButton.tsx'
import { RangeComparison } from './RangeComparison.tsx'
import { MarketFilters } from './MarketFilters.tsx'
import {
  markets,
  listDefaults,
  listRows,
  newStockList,
  type StockListState,
  type ListOptions,
} from './stockList.ts'
import { currentPeriod } from './connectionState.ts'
import { resource } from './resource.ts'
import { loadDay } from './sessions.ts'
import { MarketMap } from './MarketMap.tsx'
import { MoveButton } from './MoveButton.tsx'
import { SizeSummary } from './SizeSummary.tsx'
import { WeightSummary } from './WeightSummary.tsx'
import { BreadthStrip } from './MarketSummary.tsx'
import { BaselineSummary } from './BaselineSummary.tsx'
import { TradingCalendar } from './TradingCalendar.tsx'
import { SessionPicker } from './SessionPicker.tsx'
import { contextSource, historySource, marketSeries, pointDifference } from './context.ts'
import { useResource } from './useData.ts'
import { HistoryGap, Notice } from './Notice.tsx'
import { BreadthTrend } from './BreadthTrend.tsx'
import { DirectionButton } from './DirectionButton.tsx'
import { WatchNotice, WatchSummary } from './Watchlist.tsx'
import { useWatchlist } from './useWatchlist.ts'
import {
  Results,
  ExportList,
  Selection,
  ComparisonNotes,
  type OpenStock,
} from './MarketResults.tsx'

type Summary = ReturnType<typeof breadth>
const DailyBrief = lazy(() =>
  import('./DailyBrief.tsx').catch(() => ({
    default: () => <p role="alert">하루 요약을 열지 못했어요. 새로고침 후 다시 시도하세요.</p>,
  })),
)
const views = ['등락 분포', '종목 지도', '최근 흐름', '시총별', '목록만'] as const
const share = (value: number) => (Number.isFinite(value) ? value.toFixed(1) + '%' : '—')
function Distribution({
  summary: s,
  compare,
  previous,
  band,
  select,
}: {
  summary: Summary
  compare: ReactNode
  previous?: number | null
  band: number | null
  select: (bin: number | null) => void
}) {
  const max = Math.max(1, ...s.bins)
  return (
    <div className="board-overview">
      <section className="board-breadth">
        <div className="row wrap">
          <h3>상승 종목 비율</h3>
          {compare}
        </div>
        <div className="row wrap">
          <strong>{share(s.advance)}</strong>
          {previous != null && Number.isFinite(s.advance) && (
            <span title={'전 거래일 상승 비율 ' + share(previous)}>
              전일 대비{' '}
              <b className={tone(s.advance - previous)}>{pointDifference(s.advance - previous)}</b>
            </span>
          )}
        </div>
        <span>
          등락률 중앙값 <b className={tone(s.median)}>{percent(s.median)}</b>
        </span>
        <BreadthStrip summary={s} />
        <div className="row wrap">
          <span className="up">상승 {number(s.up)}</span>
          <span>보합 {number(s.flat)}</span>
          <span className="down">하락 {number(s.down)}</span>
        </div>
      </section>
      <section className="board-distribution">
        <div className="row wrap">
          <h3>
            등락률 분포 <small>단위 %</small>
          </h3>
          <small className="push">막대를 눌러 종목 보기</small>
        </div>
        <div className="board-bins">
          {s.bins.map((count, i) => (
            <Button
              key={bands[i]}
              aria-label={limits[i] + ' · ' + number(count) + '종목'}
              title={limits[i]}
              aria-pressed={band === i}
              disabled={!count}
              onClick={() => select(i === band ? null : i)}
            >
              <span className={tone(i - 3)}>
                <b>{number(count)}</b>
                <i style={{ height: count ? Math.max(2, Math.round((62 * count) / max)) : 0 }} />
              </span>
              <small>{bands[i]}</small>
            </Button>
          ))}
        </div>
      </section>
    </div>
  )
}

function BoardToolbar({
  time,
  market,
  view,
  setView,
  summaries,
  selectMarket,
  selectDay,
  picker,
  showBrief,
  moves,
  historyRequest,
}: {
  time: number
  market: Market
  view: (typeof views)[number]
  setView: (v: (typeof views)[number]) => void
  summaries: Record<Market, Summary>
  selectMarket: (m: Market) => void
  selectDay: (t: number) => void
  picker: ReactNode
  showBrief: () => void
  moves: ReactNode
  historyRequest: typeof contextSource
}) {
  return (
    <div className="row wrap">
      <small>상승 비율</small>
      <Segmented
        label="시장 선택"
        options={markets}
        renderLabel={(m) => (
          <>
            {m}
            <small className="market-share" aria-hidden="true" title={m + ' 기준일 상승 종목 비율'}>
              {share(summaries[m].advance)}
            </small>
          </>
        )}
        value={market}
        onChange={(v) => {
          selectMarket(v)
        }}
      />
      {live && <Segmented label="시장 요약 보기" options={views} value={view} onChange={setView} />}
      {moves}
      {live && (
        <Button size="sm" icon="report" className="brief-button" onClick={() => showBrief()}>
          하루 요약
        </Button>
      )}
      {live && (
        <TradingCalendar
          time={time}
          market={market}
          open={(next, scope) => {
            if (scope !== market) {
              selectMarket(scope)
            }
            selectDay(next)
          }}
        />
      )}
      {live && view !== '목록만' && (
        <BaselineSummary
          time={time}
          market={market}
          source={historyRequest}
          summary={summaries[market]}
          open={selectDay}
        />
      )}
      {picker}
    </div>
  )
}

function listOrder({ table, sort, ascending, order }: ListOptions) {
  return table === '기간 비교' ? sort + (ascending ? ' 오름차순' : ' 내림차순') : order + ' 순'
}
const empty: Listing[] = []
export default function Board({
  present,
  dock,
  initial,
  initialBrief,
}: {
  initial: Market
  initialBrief: boolean
  dock: (list: StockListState) => void
  present: (stock: Listing, kind: 'company' | 'chart', codes?: string[], time?: number) => void
}) {
  const latest = live ? currentPeriod().latest : sampleEnd
  const [time, setTime] = useState(latest)
  const [brief, setBrief] = useState(initialBrief)
  const past = time !== latest
  const daily = useResource(
    useMemo(() => resource(() => loadDay(time)), [time]),
    past,
  )
  const source = past ? (daily.data ?? empty) : listings
  const open: OpenStock = (stock, kind, codes) =>
    present(findListing(stock.code) ?? stock, kind, codes, past ? time : undefined)

  const [view, setView] = useState<(typeof views)[number]>('등락 분포')
  const [options, setOptions] = useState<ListOptions>(listDefaults)
  const { table, sort, order, onlyStars, band, size } = options
  function change(next: Partial<ListOptions>) {
    setOptions((previous) => ({ ...previous, ...next }))
  }
  const setBand = (band: number | null) => change({ band })
  const compare = table === '기간 비교'
  const historyRequest = useMemo(() => (past ? historySource(time) : contextSource), [past, time])
  const context = useResource(historyRequest, live && !!source.length)
  const history = compare ? context.data : undefined
  const historical = compare || needsHistory(options.ranges)
  const filterHistory = historical ? context.data : undefined
  const [picks, setPicks] = useState<Listing[] | null>(null)
  function toggle(stock: Listing) {
    setPicks((current) =>
      current?.includes(stock) ? current.filter((s) => s !== stock) : [...(current ?? []), stock],
    )
  }
  const watch = useWatchlist()
  const { codes } = watch
  const [market, setMarket] = useState<Market>(initial)
  function selectDay(next: number) {
    if (next === time) return
    setTime(next)
    if (view === '최근 흐름') setView('등락 분포')
    setBand(null)
    setPicks(null)
  }
  const picker = live && <SessionPicker key={time} time={time} select={selectDay} />
  const summaries = useMemo(
    () => ({
      전체: breadth(source, '전체'),
      KOSPI: breadth(source, 'KOSPI'),
      KOSDAQ: breadth(source, 'KOSDAQ'),
    }),
    [source],
  )
  const s = summaries[market]
  const point = useMemo(
    () => (context.data ? marketSeries(context.data, market).at(-1) : null),
    [context.data, market],
  )
  const rows = useMemo(
    () => listRows(source, market, options, codes, filterHistory),
    [source, market, options, codes, filterHistory],
  )
  if (past && !daily.data)
    return (
      <div className="market-board">
        {picker}
        <Notice source={day(time) + ' 시세'} state={daily} />
      </div>
    )
  const openChart = (stock: Listing, date: number) =>
    present(findListing(stock.code) ?? stock, 'chart', undefined, date)
  if (brief && live)
    return (
      <div className="market-board">
        <div className="row wrap brief-controls">
          <Button icon="grid" size="sm" variant="secondary" onClick={() => setBrief(false)}>
            시장 목록
          </Button>
          <b>하루 요약</b>
          {picker}
        </div>
        <Suspense fallback={<p role="status">하루 요약을 준비하고 있어요.</p>}>
          <DailyBrief
            key={time}
            stocks={source}
            time={time}
            history={historyRequest}
            chart={openChart}
            selectDay={selectDay}
            openMarket={(scope) => {
              setMarket(scope)
              setBand(null)
              setView('등락 분포')
              setBrief(false)
            }}
          />
        </Suspense>
      </div>
    )
  const first = rows[0]
  const selection = picks && (
    <Selection source={historyRequest} picks={picks} toggle={toggle} open={open} />
  )
  return (
    <div className="market-board" data-list-only={view === '목록만'}>
      <BoardToolbar
        time={time}
        market={market}
        view={view}
        setView={setView}
        summaries={summaries}
        selectMarket={(scope) => {
          setMarket(scope)
          setBand(null)
        }}
        selectDay={selectDay}
        picker={picker}
        showBrief={() => setBrief(true)}
        moves={
          live && (
            <MoveButton
              key={time}
              market={market}
              time={time}
              watch={onlyStars}
              stocks={rows}
              order={listOrder(options)}
              chart={openChart}
              visit={selectDay}
            />
          )
        }
        historyRequest={historyRequest}
      />
      <HistoryGap data={context.data} period={view === '최근 흐름' ? 79 : 60} />
      {past && (
        <small className="past-day">
          과거 시장 · {day(time)} 당시 종목과 이름이에요. 등락률은 종가와 전일 대비 금액으로
          계산해요. 회사정보는 최신 자료로 열려요.
        </small>
      )}
      {view === '목록만' ? null : view === '종목 지도' ? (
        <>
          {!historical && <Notice source="저장된 시장 시세" state={context} />}
          <MarketMap
            stocks={rows}
            context={context.data}
            watch={watch}
            open={open}
            picks={picks}
            toggle={toggle}
          />
          {selection}
        </>
      ) : view === '시총별' ? (
        <>
          {!historical && <Notice source="저장된 시장 시세" state={context} />}
          <WeightSummary
            stocks={source}
            time={time}
            history={context.data}
            market={market}
            chart={openChart}
          />
          <SizeSummary stocks={s.stocks} selected={size} select={(size) => change({ size })} />
        </>
      ) : view === '최근 흐름' ? (
        <>
          <Notice source="저장된 시장 시세" state={context} />
          {context.data && (
            <BreadthTrend
              data={context.data}
              market={market}
              selectDay={selectDay}
              chart={openChart}
              stocks={source}
            />
          )}
        </>
      ) : (
        <Distribution
          summary={s}
          previous={point?.previous}
          band={band}
          select={setBand}
          compare={
            live &&
            context.data && (
              <DirectionButton
                context={context.data}
                stocks={source}
                market={market}
                time={time}
                chart={openChart}
              />
            )
          }
        />
      )}
      <BoardFootnote summary={s} time={time} point={point} />
      <MarketFilters
        options={options}
        change={change}
        watchCount={codes.size}
        showAllMarkets={() => setMarket('전체')}
        comparing={!!picks}
        toggleCompare={() => setPicks(picks ? null : [])}
        changes={
          live &&
          !!options.ranges.length && (
            <RangeComparison
              key={time}
              market={market}
              time={time}
              stocks={source}
              options={options}
              codes={codes}
              source={historyRequest}
              chart={openChart}
            />
          )
        }
      >
        {live && (
          <RangeButton
            market={market}
            time={time}
            stocks={source}
            options={options}
            codes={codes}
            source={historyRequest}
            apply={(ranges) => change({ ranges })}
          />
        )}
        <b role="status">{number(rows.length)}종목</b>
        {live && !past && !picks && (
          <Button
            size="sm"
            icon="market"
            title="현재 조건으로 종목 목록 창을 열어요. 연결할 수 있으면 차트나 기존 목록과 종목을 공유해요."
            disabled={!first}
            onClick={() => first && dock(newStockList(first, market, options))}
          >
            목록 창 열기
          </Button>
        )}
        {live && (
          <ExportList
            rows={rows}
            time={time}
            past={past}
            context={filterHistory}
            ranges={options.ranges}
          />
        )}
      </MarketFilters>
      {watch.error && <small role="alert">관심 종목을 이 브라우저에 저장하지 못했어요.</small>}
      {onlyStars && (
        <>
          <WatchSummary
            rows={rows}
            reference={s.stocks}
            market={market}
            history={history}
            sort={sort}
          />
          <WatchNotice watch={watch} source={source} />
        </>
      )}
      {historical && view !== '최근 흐름' && <Notice source="저장된 시장 시세" state={context} />}
      {history && (
        <ComparisonNotes history={history} sort={sort} rows={rows} compact={view === '목록만'} />
      )}
      {view !== '종목 지도' && selection}
      {(!historical || filterHistory) && (
        <Results
          key={JSON.stringify([market, time, options])}
          rows={rows}
          open={open}
          order={compare ? sort : order}
          context={history}
          watch={watch}
          picks={picks}
          toggle={toggle}
        />
      )}
      <small>
        종목명을 누르면 회사정보가 열려요.{' '}
        {live && '차트 아이콘은 같은 기준의 KRX 원주가 일봉을 열어요.'}
      </small>
    </div>
  )
}

function BoardFootnote({
  summary: s,
  time,
  point,
}: {
  summary: Summary
  time: number
  point: ReturnType<typeof marketSeries>[number] | undefined
}) {
  return (
    <div className="board-footnote row wrap">
      <span>
        {live ? '금융위 KRX' : '예시'} · {day(time)} 종가 · {number(s.count)}종목
        {!!s.idle && ' · 미거래 ' + number(s.idle) + '종목 제외'}
        {!!s.missing && ' · 등락률 미제공 ' + number(s.missing) + '종목 제외'}
      </span>
      {live && (
        <span className="push">
          거래대금{' '}
          <b title={Number.isFinite(s.amount) ? won(s.amount) : undefined}>
            {compactWon(s.amount)}
          </b>
          {point && Number.isFinite(point.amountRatio) && (
            <span title={'직전 20거래일 평균 ' + compactWon(point.mean!)}>
              {' '}
              · 20일 평균의 {point.amountRatio.toFixed(2)}배
            </span>
          )}
          {Number.isFinite(s.concentration) && ' · 상위 5개 비중 ' + share(s.concentration)}
        </span>
      )}
    </div>
  )
}
