import { useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { Button, Segmented, useSize } from '@/ui'
import type { Listing } from './catalog.ts'
import type { MarketContext } from './context.ts'
import { compactWon, eok, number, percent, tone, won } from './format.ts'
import { pickLimit, type OpenStock } from './MarketResults.tsx'
import type { Watchlist } from './useWatchlist.ts'
import { Star } from './Watchlist.tsx'
import {
  colorLimit,
  mapMeasures,
  mapPeriods,
  mapSummary,
  treemap,
  type MapMeasure,
  type MapPeriod,
  type MapTile,
  type Rect,
} from './treemap.ts'
import './map.css'

function heat(rate: number, limit: number) {
  if (!Number.isFinite(rate)) return undefined
  if (!rate) return 'var(--hover)'
  const color = rate > 0 ? 'var(--red)' : 'var(--blue)'
  const amount = 12 + Math.min(Math.abs(rate) / limit, 1) * 33
  return 'color-mix(in srgb, ' + color + ' ' + amount + '%, var(--panel))'
}

function amount(value: number, measure: MapMeasure) {
  return measure === '거래대금' ? compactWon(value) : eok(value) + '원'
}
function describe(tile: MapTile, measure: MapMeasure, period: MapPeriod) {
  const { stock, rate, value, rank, share } = tile
  return [
    stock.name,
    stock.code,
    measure + ' ' + rank + '위',
    amount(value, measure),
    '비중 ' + share.toFixed(2) + '%',
    period + ' 등락률 ' + (Number.isFinite(rate) ? percent(rate) : '자료 부족'),
  ].join(' · ')
}

function tileLabel(
  { stock, rate, value, rank }: MapTile,
  { width, height }: Rect,
  measure: MapMeasure,
) {
  const label = Number.isFinite(rate) ? percent(rate) : '—'
  if (height < 20 || width < 22) return null
  if (width < 48)
    return (
      <b>
        {rank}
        {width >= 36 ? '위' : ''}
      </b>
    )
  if (height < 40) return <b>{stock.name}</b>
  return (
    <>
      <b>{stock.name}</b>
      {width >= 56 && <span>{label}</span>}
      {width > 112 && height > 96 && <span>{amount(value, measure)}</span>}
    </>
  )
}

function Tiles({
  tiles,
  selected,
  choose,
  measure,
  period,
}: {
  tiles: MapTile[]
  selected: number
  choose: (n: number) => void
  measure: MapMeasure
  period: MapPeriod
}) {
  const box = useRef<HTMLDivElement>(null)
  const { width, height } = useSize(box)
  const bounds = useMemo(() => treemap(tiles, width, height), [tiles, width, height])
  function navigate(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    const moves: Record<string, number> = {
      ArrowRight: index + 1,
      ArrowDown: index + 1,
      ArrowLeft: index - 1,
      ArrowUp: index - 1,
      Home: 0,
      End: tiles.length - 1,
    }
    const target = moves[event.key]
    if (target == null) return
    event.preventDefault()
    const i = Math.min(tiles.length - 1, Math.max(0, target))
    box.current?.querySelectorAll('button')[i]?.focus()
  }
  return (
    <div
      className="map-tiles"
      ref={box}
      role="group"
      aria-label="종목별 등락률 지도 · 방향키로 순위 이동"
    >
      {bounds.map((rect, i) => {
        const tile = tiles[i]!
        const label = describe(tile, measure, period)
        const missing = !Number.isFinite(tile.rate)
        return (
          <Button
            key={tile.stock.code}
            style={{ ...rect, backgroundColor: heat(tile.rate, colorLimit[period]) }}
            className={'map-tile' + (missing ? ' missing' : '')}
            aria-pressed={i === selected}
            aria-label={label}
            title={label}
            tabIndex={i === selected ? 0 : -1}
            onKeyDown={(e) => navigate(e, i)}
            onFocus={() => choose(i)}
            onClick={() => choose(i)}
          >
            {tileLabel(tile, rect, measure)}
          </Button>
        )
      })}
    </div>
  )
}

type Props = {
  stocks: readonly Listing[]
  context?: MarketContext
  watch: Watchlist
  open: OpenStock
  picks: Listing[] | null
  toggle: (stock: Listing) => void
}
const limits = ['10개', '20개', '40개'] as const
export function MarketMap({ stocks, context, watch, open, picks, toggle }: Props) {
  const [measure, setMeasure] = useState<MapMeasure>('거래대금')
  const [period, setPeriod] = useState<MapPeriod>('1일')
  const [limit, setLimit] = useState<(typeof limits)[number]>(() =>
    matchMedia('(max-width: 590px)').matches ? '10개' : '20개',
  )
  const [code, setCode] = useState('')
  const result = useMemo(
    () => mapSummary(stocks, measure, Number.parseInt(limit, 10), period, context),
    [stocks, measure, limit, period, context],
  )
  const { tiles, count, share } = result
  const index = Math.max(
    0,
    tiles.findIndex((t) => t.stock.code === code),
  )
  const tile = tiles[index]
  const selected = tile && !!picks?.includes(tile.stock)
  const full = (picks?.length ?? 0) >= pickLimit
  const max = colorLimit[period]
  const choose = (i: number) => setCode(tiles[i]!.stock.code)
  return (
    <section className="market-map" aria-label="종목 지도">
      <div className="row wrap map-controls">
        <div className="row">
          <small>면적</small>
          <Segmented
            label="면적 기준"
            options={mapMeasures}
            value={measure}
            onChange={setMeasure}
          />
        </div>
        <div className="row">
          <small>등락률</small>
          <Segmented
            label="지도 등락률 기간"
            options={mapPeriods}
            value={period}
            onChange={setPeriod}
          />
        </div>
        <div className="row">
          <small>상위</small>
          <Segmented label="지도 표시 종목 수" options={limits} value={limit} onChange={setLimit} />
        </div>
      </div>
      {tile ? (
        <>
          <div className="row wrap map-key">
            <span>
              목록 {number(count)}종목 중 <b>상위 {tiles.length}개</b> · {measure}의{' '}
              <b>{share.toFixed(1)}%</b>
            </span>
            <small className="row">
              −{max}%{' '}
              <i
                aria-hidden="true"
                style={{
                  background:
                    'linear-gradient(90deg, ' +
                    heat(-max, max) +
                    ', var(--hover), ' +
                    heat(max, max) +
                    ')',
                }}
              />{' '}
              +{max}%
              <em className="missing" aria-hidden="true" /> 자료 부족
            </small>
          </div>
          <Tiles {...{ tiles, selected: index, choose, measure, period }} />
          <div className="map-readout row wrap">
            <div className="row">
              <Button
                aria-label="지도 이전 순위"
                disabled={!index}
                onClick={() => choose(index - 1)}
              >
                ‹
              </Button>
              <b>{tile.rank}위</b>
              <Button
                aria-label="지도 다음 순위"
                disabled={index === tiles.length - 1}
                onClick={() => choose(index + 1)}
              >
                ›
              </Button>
            </div>
            <div className="row wrap" aria-live="polite">
              <Button
                className="map-name"
                aria-label={tile.stock.name + ' 회사정보 보기'}
                onClick={() => open(tile.stock, 'company')}
              >
                {tile.stock.name} ↗
              </Button>
              <small>
                {tile.stock.market} · {tile.stock.code}
              </small>
              <span>{won(tile.stock.price)}</span>
              <span>
                {period} <b className={tone(tile.rate)}>{percent(tile.rate)}</b>
              </span>
              <span>
                {measure} <b>{amount(tile.value, measure)}</b> · {tile.share.toFixed(2)}%
              </span>
            </div>
            <div className="row">
              <Star watch={watch} stock={tile.stock} />
              <Button
                size="sm"
                aria-label={tile.stock.name + ' 지도에서 비교 ' + (selected ? '해제' : '추가')}
                aria-pressed={selected}
                disabled={full && !selected}
                onClick={() => toggle(tile.stock)}
              >
                {selected ? '비교 해제' : full ? pickLimit + '개 선택됨' : '비교 추가'}
              </Button>
              <Button
                size="sm"
                variant="secondary"
                icon="chart"
                onClick={() => open(tile.stock, 'chart')}
              >
                일봉
              </Button>
            </div>
          </div>
          <small>
            종목을 누르거나 방향키로 순위를 이동하세요. 면적은 표시된 종목끼리 비교하고, 비중은
            검색·필터 결과 중 {measure}이 있는 거래 종목 합계로 계산해요.
            {period !== '1일' && ' 등락률은 일별 기준가를 반영한 누적값이에요.'}
          </small>
        </>
      ) : (
        <small>지도에 표시할 {measure} 자료가 없어요. 목록의 검색·필터를 확인하세요.</small>
      )}
    </section>
  )
}
