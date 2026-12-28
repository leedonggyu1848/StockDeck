import { useLayoutEffect, useMemo, useRef } from 'react'
import { Button, Select, Trend } from '@/ui'
import { chartState } from '../chart/model.ts'
import { selectPricing } from '../chart/options.ts'
import type { Panel } from '../workspace/state.ts'
import { activityMetrics } from './activity.ts'
import { listings, type Listing } from './catalog.ts'
import { currentPeriod } from './connectionState.ts'
import { contextSource, type Activity } from './context.ts'
import { compactWon, day, eok, number, percent, tone, volume, won } from './format.ts'
import { needsHistory } from './numericFilters.ts'
import { RangeButton } from './RangeButton.tsx'
import { ListControls } from './ListControls.tsx'
import { live } from './mode.ts'
import { HistoryGap, Notice } from './Notice.tsx'
import { listedChange } from './rankings.ts'
import { listDefaults, listRows, type ListOptions, type StockListState } from './stockList.ts'
import { useResource } from './useData.ts'
import { useWatchlist } from './useWatchlist.ts'
import { Star, WatchNotice } from './Watchlist.tsx'
import './list.css'

const pageSize = 50
type Props = {
  state: StockListState
  update: (next: StockListState) => void
  open: (panel: Panel) => void
  linked: string
}

function column({ table, sort, order }: ListOptions) {
  if (table === '기간 비교') return sort === '20일 등락률' ? '거래대금' : sort
  return order === '상승률' || order === '하락률' ? '코드' : order
}
function value(stock: Listing, metric: ReturnType<typeof column>, activity?: Activity) {
  switch (metric) {
    case '코드':
      return stock.code
    case '시가총액':
      return eok(stock.capitalization) + '원'
    case '거래량':
      return stock.quote ? volume(stock.quote.volume) + '주' : '—'
    case '거래대금':
      return compactWon(stock.quote?.amount ?? Number.NaN)
    case '거래량 배수':
    case '거래대금 배수':
    case '5일 등락률':
    case '60일 등락률': {
      const n = activityMetrics(stock, activity)[metric]
      if (!Number.isFinite(n)) return '—'
      return metric.endsWith('배수') ? n.toFixed(2) + '배' : percent(n)
    }
  }
}

function ListTrend({ activity }: { activity?: Activity }) {
  const rate = activity?.changes[20] ?? Number.NaN
  const trend = activity?.trend20Bps
  return (
    <span className={'list-trend ' + tone(rate)}>
      {trend?.length === 21 ? (
        <Trend label="20일 누적 등락률 흐름" lines={[{ values: trend, color: 'currentColor' }]} />
      ) : (
        <small>{activity ? '자료 부족' : '—'}</small>
      )}
      {percent(rate)}
    </span>
  )
}

export function StockListPanel({ state, update, open, linked }: Props) {
  const { stock, options, market } = state
  const watch = useWatchlist()
  const history = useResource(contextSource, live)
  const rows = useMemo(
    () => listRows(listings, market, options, watch.codes, history.data),
    [market, options, watch.codes, history.data],
  )
  const needsPeriod = options.table === '기간 비교' || needsHistory(options.ranges)
  const pages = Math.max(1, Math.ceil(rows.length / pageSize))
  const page = Math.min(state.page, pages - 1)
  const start = page * pageSize
  const selected = rows.findIndex((s) => s.code === stock.code)
  const list = useRef<HTMLOListElement>(null)
  const seek = useRef(false)
  function focusSelected() {
    list.current?.querySelector<HTMLButtonElement>('.list-stock[aria-pressed=true]')?.focus()
  }
  useLayoutEffect(() => {
    if (seek.current) {
      focusSelected()
      seek.current = false
    } else if (list.current) list.current.scrollTop = 0
  }, [page, options, market])
  function find() {
    const target = Math.floor(selected / pageSize)
    if (target === page) focusSelected()
    else {
      seek.current = true
      update({ ...state, page: target })
    }
  }
  const metric = column(options)
  if (!live) return <p>종목 목록은 KRX 시세를 연결하면 이용할 수 있어요.</p>
  return (
    <div className="stock-list">
      <ListControls
        options={options}
        market={market}
        count={watch.codes.size}
        change={(next, scope = market) =>
          update({ ...state, market: scope, page: 0, options: { ...options, ...next } })
        }
      />
      <div className="row wrap list-stamp">
        <small>
          KRX {day(currentPeriod().latest)} · 거래 {number(rows.length)}종목
        </small>
        <RangeButton
          compact
          market={market}
          time={currentPeriod().latest}
          stocks={listings}
          options={options}
          codes={watch.codes}
          source={contextSource}
          apply={(ranges) => update({ ...state, page: 0, options: { ...options, ranges } })}
        />
        <Button
          size="sm"
          onClick={() => update({ ...state, page: 0, market: '전체', options: listDefaults })}
        >
          초기화
        </Button>
      </div>
      {watch.error && <small role="alert">관심 종목을 저장하지 못했어요.</small>}
      {options.onlyStars && <WatchNotice watch={watch} source={listings} />}
      <Notice state={history} source="기간 시세" />
      <HistoryGap data={history.data} period={needsPeriod ? 60 : 20} />
      <div className="list-head">
        <span>종목 · {metric}</span>
        <span title="종목별로 눈금이 달라요. 숫자는 20거래일 누적 등락률이에요.">20일 흐름</span>
        <span>종가 · 등락률</span>
      </div>
      <ol ref={list} aria-label="거래 종목" start={start + 1}>
        {!rows.length && (!needsPeriod || history.data) && (
          <li className="list-none">조건에 맞는 거래 종목이 없어요.</li>
        )}
        {rows.slice(start, start + pageSize).map((s, i) => {
          const activity = history.data?.activity[s.code]
          const change = listedChange(s)
          const detail = value(s, metric, activity)
          return (
            <li className="list-row" key={s.code}>
              <Star watch={watch} stock={s} />
              <Button
                className="list-stock"
                aria-pressed={stock.code === s.code}
                title={s.name + ' · ' + s.market + ' ' + s.code + ' · ' + metric + ' ' + detail}
                onClick={() => update({ ...state, stock: s, page })}
                onKeyDown={(e) => {
                  if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
                  e.preventDefault()
                  const buttons = list.current?.querySelectorAll<HTMLButtonElement>('.list-stock')
                  buttons?.[i + (e.key === 'ArrowDown' ? 1 : -1)]?.focus()
                }}
              >
                <span>
                  <b>{s.name}</b>
                  <small>{detail}</small>
                </span>
                <ListTrend activity={activity} />
                <span>
                  <b>{won(s.price)}</b>
                  <span className={tone(change)}>{percent(change)}</span>
                </span>
              </Button>
            </li>
          )
        })}
      </ol>
      <div className="row list-pages">
        <Button
          size="sm"
          aria-label="이전 종목 페이지"
          disabled={page === 0}
          onClick={() => update({ ...state, page: page - 1 })}
        >
          이전
        </Button>
        <Select
          variant="compact"
          aria-label="종목 페이지"
          value={page}
          onChange={(e) => update({ ...state, page: +e.target.value })}
        >
          {Array.from({ length: pages }, (_, i) => (
            <option key={i} value={i}>
              {i + 1} / {pages}
            </option>
          ))}
        </Select>
        <Button
          size="sm"
          aria-label="다음 종목 페이지"
          disabled={page + 1 >= pages}
          onClick={() => update({ ...state, page: page + 1 })}
        >
          다음
        </Button>
        <Button
          className="push"
          size="sm"
          disabled={selected < 0}
          title={
            selected < 0 ? '현재 조건에서 선택한 종목을 찾을 수 없어요.' : '선택한 종목 위치로 이동'
          }
          onClick={find}
        >
          {selected < 0 ? '목록 밖' : '선택 위치'}
        </Button>
      </div>
      <div className="list-detail">
        <div className="row">
          <span title={stock.name + ' · ' + stock.code}>
            <b>{stock.name}</b>
            <small>
              {stock.market} {stock.code}
            </small>
          </span>
          <Button
            className="push"
            size="sm"
            variant="secondary"
            onClick={() => {
              const chart = chartState(stock)
              open({ ...chart, display: selectPricing(chart.display, 'krx-raw') })
            }}
          >
            KRX 일봉
          </Button>
          <Button
            size="sm"
            variant="secondary"
            onClick={() => open({ kind: 'company', stock, section: '개요' })}
          >
            회사정보
          </Button>
        </div>
        <small>
          {linked
            ? '종목 연결 · ' + linked + ' /'
            : '창 연결에서 같은 색을 고르면 종목을 공유해요.'}{' '}
          선은 종목별 눈금이에요.
        </small>
      </div>
    </div>
  )
}
