import { useMemo, useState } from 'react'
import { Button, Dialog, Input, Segmented, Select } from '@/ui'
import type { TabId } from '../workspace/layout.ts'
import { createPanel, newTab } from '../workspace/state.ts'
import { changeSeries } from '../chart/transitions.ts'
import { useCommands } from '../workspace/commands.tsx'
import { findListing, listings, searchStocks, type Listing } from './catalog.ts'
import { bandIndex, bands, breadth, limits } from './breadth.ts'
import { day, number, percent, tone, won } from './format.ts'
import { sampleEnd } from './mock.ts'
import { live } from './mode.ts'
import { listedChange, marketOverview, rankingKeys, type Market, type Ranking } from './rankings.ts'
import {
  comparisons,
  conditions,
  compareActivity,
  type Comparison,
  type Condition,
} from './activity.ts'
import { currentPeriod } from './connectionState.ts'
import { resource } from './resource.ts'
import { loadDay } from './sessions.ts'
import { SessionPicker } from './SessionPicker.tsx'
import { contextSource, historySource } from './context.ts'
import { useResource } from './useData.ts'
import { Notice } from './Notice.tsx'
import { BreadthTrend } from './BreadthTrend.tsx'
import { useWatchlist, WatchNotice } from './Watchlist.tsx'
import { Results, money, Selection, type OpenStock } from './MarketResults.tsx'
import './board.css'

type Summary = ReturnType<typeof breadth>
const markets = ['전체', 'KOSPI', 'KOSDAQ'] as const
const share = (value: number) => (Number.isFinite(value) ? value.toFixed(1) + '%' : '—')
function Distribution({
  summary: s,
  band,
  select,
}: {
  summary: Summary
  band: number | null
  select: (bin: number | null) => void
}) {
  const max = Math.max(1, ...s.bins)
  return (
    <div className="board-overview">
      <section className="board-breadth">
        <h3>상승 종목 비율</h3>
        <strong>{share(s.advance)}</strong>
        <span>
          등락률 중앙값 <b className={tone(s.median)}>{percent(s.median)}</b>
        </span>
        <div className="board-strip" aria-hidden="true">
          <i className="up" style={{ flex: s.up }} />
          <i style={{ flex: s.flat }} />
          <i className="down" style={{ flex: s.down }} />
        </div>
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

const empty: Listing[] = []
function Board({
  present,
}: {
  present: (stock: Listing, kind: 'company' | 'chart', codes?: string[], time?: number) => void
}) {
  const latest = live ? currentPeriod().latest : sampleEnd
  const [time, setTime] = useState(latest)
  const past = time !== latest
  const daily = useResource(
    useMemo(() => resource(() => loadDay(time)), [time]),
    past,
  )
  const source = past ? (daily.data ?? empty) : listings
  const open: OpenStock = (stock, kind, codes) =>
    present(findListing(stock.code) ?? stock, kind, codes, past ? time : undefined)

  const [view, setView] = useState<'등락 분포' | '최근 흐름'>('등락 분포')
  const [table, setTable] = useState<'당일 시세' | '기간 비교'>('당일 시세')
  const [sort, setSort] = useState<Comparison>('20일 등락률')
  const [ascending, setAscending] = useState(false)
  const [filter, setFilter] = useState<Condition>('모든 종목')
  const compare = table === '기간 비교'
  const historyRequest = useMemo(() => (past ? historySource(time) : contextSource), [past, time])
  const context = useResource(
    historyRequest,
    live && !!source.length && (view === '최근 흐름' || compare),
  )
  const history = compare ? context.data : undefined
  const [picks, setPicks] = useState<Listing[] | null>(null)
  function toggle(stock: Listing) {
    setPicks((current) =>
      current?.includes(stock) ? current.filter((s) => s !== stock) : [...(current ?? []), stock],
    )
  }
  const watch = useWatchlist()
  const { codes } = watch
  const [onlyStars, setOnlyStars] = useState(false)
  const [market, setMarket] = useState<Market>('전체')
  const [order, setOrder] = useState<Ranking>(live ? '거래대금' : '시가총액')
  const [query, setQuery] = useState('')
  const [band, setBand] = useState<number | null>(null)
  function selectDay(next: number) {
    if (next === time) return
    setTime(next)
    setView('등락 분포')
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
  const rows = useMemo(() => {
    const eligible = searchStocks(query, source).filter(
      (stock) =>
        (!onlyStars || codes.has(stock.code)) &&
        stock.quote?.volume !== 0 &&
        (band === null || bandIndex(listedChange(stock)) === band),
    )
    if (compare)
      return history ? compareActivity(eligible, history, market, sort, ascending, filter) : []
    return marketOverview(eligible, market, order).rows
  }, [
    source,
    band,
    market,
    order,
    query,
    compare,
    history,
    sort,
    ascending,
    filter,
    onlyStars,
    codes,
  ])
  if (past && !daily.data)
    return (
      <div className="market-board">
        {picker}
        <Notice source={day(time) + ' 시세'} state={daily} />
      </div>
    )
  return (
    <div className="market-board">
      <div className="row wrap">
        <small>상승 비율</small>
        <Segmented
          label="시장 선택"
          options={markets}
          renderLabel={(m) => (
            <>
              {m}
              <small
                className="market-share"
                aria-hidden="true"
                title={m + ' 기준일 상승 종목 비율'}
              >
                {share(summaries[m].advance)}
              </small>
            </>
          )}
          value={market}
          onChange={(v) => {
            setMarket(v)
            setBand(null)
          }}
        />
        {live && (
          <Segmented
            label="시장 요약 보기"
            options={['등락 분포', '최근 흐름'] as const}
            value={view}
            onChange={setView}
          />
        )}
        {picker}
      </div>
      {past && (
        <small className="past-day">
          과거 시장 · {day(time)} 당시 종목과 이름이에요. 등락률은 종가와 전일 대비 금액으로
          계산해요. 회사정보는 최신 자료로 열려요.
        </small>
      )}
      {view === '최근 흐름' ? (
        <>
          <Notice source="저장된 시장 시세" state={context} />
          {context.data && (
            <BreadthTrend data={context.data} market={market} selectDay={selectDay} />
          )}
        </>
      ) : (
        <Distribution summary={s} band={band} select={setBand} />
      )}
      <div className="board-footnote row wrap">
        <span>
          {live ? '금융위 KRX' : '예시'} · {day(time)} 종가 · {number(s.count)}종목
          {!!s.idle && ' · 미거래 ' + number(s.idle) + '종목 제외'}
          {!!s.missing && ' · 등락률 미제공 ' + number(s.missing) + '종목 제외'}
        </span>
        {live && (
          <span className="push">
            거래대금{' '}
            <b title={Number.isFinite(s.amount) ? won(s.amount) : undefined}>{money(s.amount)}</b>
            {Number.isFinite(s.concentration) && ' · 상위 5개 비중 ' + share(s.concentration)}
          </span>
        )}
      </div>
      <div className="board-filters row wrap">
        {live && (
          <Segmented
            label="종목 목록 보기"
            options={['당일 시세', '기간 비교'] as const}
            value={table}
            onChange={setTable}
          />
        )}
        <Button
          className="watch-toggle"
          icon="star"
          aria-label="관심 종목만 보기"
          aria-pressed={onlyStars}
          onClick={() => {
            setOnlyStars(!onlyStars)
            setQuery('')
            setBand(null)
            setFilter('모든 종목')
            setMarket('전체')
          }}
        >
          관심 {codes.size}
        </Button>
        <Button
          icon="compare"
          className="watch-toggle"
          aria-pressed={!!picks}
          onClick={() => setPicks(picks ? null : [])}
        >
          차트 비교
        </Button>
        <b role="status">{number(rows.length)}종목</b>
        {band !== null && (
          <Button
            size="sm"
            icon="close"
            aria-label="등락률 필터 해제"
            onClick={() => setBand(null)}
          >
            {limits[band]}
          </Button>
        )}
        <Input
          aria-label="시장 목록 검색"
          className="push"
          placeholder="종목명 · 초성 · 코드"
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
        {compare ? (
          <>
            <Select
              aria-label="비교 조건"
              value={filter}
              onChange={(e) => setFilter(e.target.value as Condition)}
            >
              {conditions.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </Select>
            <Select
              aria-label="비교 정렬"
              value={sort}
              onChange={(e) => setSort(e.target.value as Comparison)}
            >
              {comparisons.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </Select>
            <Button
              aria-label={ascending ? '오름차순' : '내림차순'}
              icon={ascending ? 'up' : 'down'}
              onClick={() => setAscending(!ascending)}
            >
              {ascending ? '낮은 순' : '높은 순'}
            </Button>
          </>
        ) : (
          <Select
            aria-label="시장 목록 정렬"
            value={order}
            onChange={(event) => setOrder(event.target.value as Ranking)}
          >
            {rankingKeys
              .filter((key) => live || key !== '거래대금')
              .map((key) => (
                <option key={key} value={key}>
                  {key} 순
                </option>
              ))}
          </Select>
        )}
      </div>
      {watch.error && <small role="alert">관심 종목을 이 브라우저에 저장하지 못했어요.</small>}
      {onlyStars && <WatchNotice watch={watch} source={source} />}
      {compare && view !== '최근 흐름' && <Notice source="저장된 시장 시세" state={context} />}
      {history && (
        <small className="board-definitions">
          {([5, 20, 60] as const)
            .map((n) =>
              history.days[n] ? n + '일 전 ' + day(history.days[n]) : n + '일 자료 부족',
            )
            .join(' · ')}
          <br />
          원주가 기준이라 주식 분할·병합의 영향이 포함돼요. 배수는 기준일을 뺀 직전 20거래일 평균
          대비예요. 고가·저가 돌파는 같은 기간의 고가·저가와 기준일 종가를 비교해요. 자료가 부족하면
          —로 표시해요.
        </small>
      )}
      {picks && <Selection picks={picks} toggle={toggle} open={open} />}
      {(!compare || history) && (
        <Results
          key={JSON.stringify([
            market,
            order,
            query,
            band,
            table,
            sort,
            ascending,
            filter,
            onlyStars,
          ])}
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

export function MarketBoard({ anchor }: { anchor: TabId | null }) {
  const dispatch = useCommands()
  const [visible, setVisible] = useState(false)
  return (
    <>
      <Button
        icon="grid"
        className="board-trigger"
        aria-label="시장 한눈에"
        title="시장 한눈에"
        onClick={() => setVisible(true)}
      >
        <span>시장 한눈에</span>
      </Button>
      {visible && (
        <Dialog title="시장 한눈에" wide close={() => setVisible(false)}>
          <Board
            present={(stock, kind, codes, time) => {
              let panel = createPanel(kind, stock)
              if (panel.kind === 'chart' && live) {
                panel = changeSeries(panel, { basis: 'krx-raw' })
                if (time !== undefined) panel.target = { kind: '시장 기준일', time, pending: true }
              }
              if (panel.kind === 'chart' && codes) panel.compare = { codes, anchor: null }
              dispatch({
                type: 'open',
                anchor,
                id: newTab(),
                panel,
              })
              setVisible(false)
            }}
          />
        </Dialog>
      )}
    </>
  )
}
