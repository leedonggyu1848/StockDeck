import { useMemo, useState } from 'react'
import { Button, Dialog, IconButton, Input, Segmented, Select, Table } from '@/ui'
import type { TabId } from '../workspace/layout.ts'
import { createPanel, newTab } from '../workspace/state.ts'
import { changeSeries } from '../chart/transitions.ts'
import { useCommands } from '../workspace/commands.tsx'
import { listings, searchStocks, type Listing } from './catalog.ts'
import { bandIndex, bands, breadth, limits } from './breadth.ts'
import { day, eok, number, percent, tone, volume, won } from './format.ts'
import { sampleEnd } from './mock.ts'
import { live } from './mode.ts'
import {
  listedChange,
  marketOverview,
  rankingKeys,
  rankValue,
  type Market,
  type Ranking,
} from './rankings.ts'
import {
  activityMetrics,
  comparisons,
  conditions,
  compareActivity,
  type Comparison,
  type Condition,
} from './activity.ts'
import { contextSource, type MarketContext } from './context.ts'
import { useResource } from './useData.ts'
import { Notice } from './Notice.tsx'
import { BreadthTrend } from './BreadthTrend.tsx'
import { Star, useWatchlist, WatchNotice, type Watchlist } from './Watchlist.tsx'
import './board.css'

type Summary = ReturnType<typeof breadth>
const markets = ['전체', 'KOSPI', 'KOSDAQ'] as const
const share = (value: number) => (Number.isFinite(value) ? value.toFixed(1) + '%' : '—')
const money = (value: number) =>
  Number.isFinite(value) ? (value < 1e8 ? won(value) : eok(value / 1e8) + '원') : '—'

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

type OpenStock = (stock: Listing, kind: 'company' | 'chart') => void
function Results({
  rows,
  order,
  open,
  context,
  watch,
}: {
  rows: Listing[]
  order: Ranking | Comparison
  open: OpenStock
  context?: MarketContext
  watch: Watchlist
}) {
  const [limit, setLimit] = useState(25)
  return (
    <div className="board-results">
      <Table variant="sticky" aria-label="조건에 맞는 종목">
        <thead>
          <tr>
            <th>종목</th>
            <th>종가</th>
            <th>등락률</th>
            {context ? (
              comparisons.map((k) => (
                <th key={k} className={k === order ? 'compare-key' : ''}>
                  {k.replace(' 등락률', '')}
                </th>
              ))
            ) : (
              <>
                {live && <th>거래대금</th>}
                <th>거래량</th>
                <th>시가총액</th>
              </>
            )}
            <th>열기</th>
          </tr>
        </thead>
        <tbody>
          {rows.slice(0, limit).map((stock) => {
            const rate = listedChange(stock)
            const values = context && activityMetrics(stock, context.activity[stock.code])
            const amount = rankValue(stock, '거래대금')
            const count = rankValue(stock, '거래량')
            return (
              <tr key={stock.code}>
                <td aria-label={stock.name}>
                  <div className="row">
                    <Star watch={watch} stock={stock} />
                    <Button title={stock.name + ' 회사정보'} onClick={() => open(stock, 'company')}>
                      <b>{stock.name}</b>
                      <small>
                        {stock.market} · {stock.code}
                      </small>
                    </Button>
                  </div>
                </td>
                <td>{won(stock.price)}</td>
                <td className={tone(rate)}>{percent(rate)}</td>
                {values ? (
                  comparisons.map((key) => {
                    const v = values[key]
                    const ratio = key.endsWith('배수')
                    return (
                      <td key={key} className={ratio ? (v >= 2 ? 'strong-ratio' : '') : tone(v)}>
                        {ratio ? (Number.isFinite(v) ? v.toFixed(2) + '배' : '—') : percent(v)}
                      </td>
                    )
                  })
                ) : (
                  <>
                    {live && <td title={won(amount)}>{money(amount)}</td>}
                    <td title={number(count) + '주'}>{volume(count)}주</td>
                    <td>{eok(stock.capitalization)}원</td>
                  </>
                )}
                <td>
                  <IconButton
                    label={stock.name + ' 차트 열기'}
                    icon="chart"
                    onClick={() => open(stock, 'chart')}
                  />
                </td>
              </tr>
            )
          })}
        </tbody>
      </Table>
      {!rows.length && <p className="empty-message">조건에 맞는 종목이 없어요.</p>}
      {limit < rows.length && (
        <Button className="board-more" onClick={() => setLimit(limit + 50)}>
          {order} 순으로 더 보기 · {number(rows.length - limit)}개 남음
        </Button>
      )}
    </div>
  )
}

function Board({ open }: { open: OpenStock }) {
  const [view, setView] = useState<'등락 분포' | '최근 흐름'>('등락 분포')
  const [table, setTable] = useState<'당일 시세' | '기간 비교'>('당일 시세')
  const [sort, setSort] = useState<Comparison>('20일 등락률')
  const [ascending, setAscending] = useState(false)
  const [filter, setFilter] = useState<Condition>('모든 종목')
  const compare = table === '기간 비교'
  const context = useResource(contextSource, live && (view === '최근 흐름' || compare))
  const history = compare ? context.data : undefined
  const watch = useWatchlist()
  const { codes } = watch
  const [onlyStars, setOnlyStars] = useState(false)
  const [market, setMarket] = useState<Market>('전체')
  const [order, setOrder] = useState<Ranking>(live ? '거래대금' : '시가총액')
  const [query, setQuery] = useState('')
  const [band, setBand] = useState<number | null>(null)
  const summaries = useMemo(
    () => ({
      전체: breadth(listings, '전체'),
      KOSPI: breadth(listings, 'KOSPI'),
      KOSDAQ: breadth(listings, 'KOSDAQ'),
    }),
    [],
  )
  const s = summaries[market]
  const rows = useMemo(() => {
    const eligible = searchStocks(query).filter(
      (stock) =>
        (!onlyStars || codes.has(stock.code)) &&
        stock.quote?.volume !== 0 &&
        (band === null || bandIndex(listedChange(stock)) === band),
    )
    if (compare)
      return history ? compareActivity(eligible, history, market, sort, ascending, filter) : []
    return marketOverview(eligible, market, order).rows
  }, [band, market, order, query, compare, history, sort, ascending, filter, onlyStars, codes])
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
                title={m + ' 최근일 상승 종목 비율'}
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
        <small className="push">
          {live ? '금융위원회 · KRX' : '예시'} 종가 · {day(listings[0]?.quote?.time ?? sampleEnd)}
        </small>
      </div>
      {view === '최근 흐름' ? (
        <>
          <Notice source="저장된 시장 시세" state={context} />
          {context.data && <BreadthTrend data={context.data} market={market} />}
        </>
      ) : (
        <Distribution summary={s} band={band} select={setBand} />
      )}
      <div className="board-footnote row wrap">
        <span>
          최근일 분포 {number(s.count)}종목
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
      {onlyStars && <WatchNotice watch={watch} />}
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
          대비예요. 고가·저가 돌파는 같은 기간의 고가·저가와 최근 종가를 비교해요. 자료가 부족하면
          —로 표시해요.
        </small>
      )}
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
            open={(stock, kind) => {
              const panel = createPanel(kind, stock)
              dispatch({
                type: 'open',
                anchor,
                id: newTab(),
                panel:
                  panel.kind === 'chart' && live
                    ? changeSeries(panel, { basis: 'krx-raw' })
                    : panel,
              })
              setVisible(false)
            }}
          />
        </Dialog>
      )}
    </>
  )
}
