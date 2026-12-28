import { useWatchlist } from '../market/useWatchlist.ts'
import { Input, Select } from './components/Fields.tsx'
import { Button } from './components/Button.tsx'
import { useId, useMemo, useRef, useState } from 'react'
import { listings, searchStocks, type Listing } from '../market/catalog.ts'
import { day, eok, number, percent, tone, volume, won } from '../market/format.ts'
import { sampleEnd } from '../market/mock.ts'
import {
  listedChange,
  marketOverview,
  ranks,
  rankValue,
  rankingKeys,
  type Market,
  type Ranking,
} from '../market/rankings.ts'
import { Icon } from './Icon.tsx'
import { Floating } from './Popover.tsx'

export function Mark({ stock }: { stock: Listing }) {
  return (
    <span className="stock-mark" aria-hidden="true" style={{ backgroundColor: stock.color }}>
      {stock.mark}
    </span>
  )
}

type Props = { stock: Listing | null; onSelect: (stock: Listing) => void; label: string }
type Order = Ranking | '기본'

function RankValue({ stock, order }: { stock: Listing; order: Order }) {
  if (order === '기본' || order === '상승률' || order === '하락률') return null
  const value = rankValue(stock, order)
  if (order === '거래량') return <small title={number(value) + '주'}>{volume(value)}주</small>
  if (order === '시가총액') return <small title={number(value) + '억 원'}>{eok(value)} 원</small>
  return <small title={won(value)}>{value < 1e8 ? won(value) : eok(value / 1e8) + ' 원'}</small>
}

export function StockSearch({ stock, onSelect, label }: Props) {
  const ref = useRef<HTMLInputElement>(null)
  const shell = useRef<HTMLLabelElement>(null)
  const { codes } = useWatchlist()
  const [onlyStars, setOnlyStars] = useState(false)
  const starButton = useRef<HTMLButtonElement>(null)
  const [query, setQuery] = useState('')
  const [open, setOpen] = useState(false)
  const [index, setIndex] = useState(0)
  const [market, setMarket] = useState<Market>('전체')
  const [order, setOrder] = useState<Order>('기본')
  const marketSelect = useRef<HTMLSelectElement>(null)
  const id = useId()
  const term = query.trim()
  const source = useMemo(
    () => (onlyStars ? listings.filter((s) => codes.has(s.code)) : listings),
    [onlyStars, codes],
  )
  const overview = useMemo(
    () => (open && !term ? marketOverview(source, market, order) : null),
    [open, term, market, order, source],
  )
  const matches = overview?.rows ?? (open ? searchStocks(term, source) : [])
  const results = matches.slice(0, 40)
  const positions = overview && order !== '기본' ? ranks(results, order) : null
  const quote = listings[0]?.quote
  function close() {
    setOnlyStars(false)
    setOpen(false)
    setQuery('')
    setIndex(0)
    setMarket('전체')
    setOrder('기본')
  }
  function choose(s: Listing) {
    onSelect(s)
    close()
    ref.current?.blur()
  }
  function highlight(next: number) {
    if (!results.length) return
    const current = (next + results.length) % results.length
    setIndex(current)
    document.getElementById(id + current)?.scrollIntoView({ block: 'nearest' })
  }
  return (
    <label className="search" ref={shell}>
      <Icon name="search" size={15} />
      <Input
        variant="embedded"
        aria-label={label}
        ref={ref}
        role="combobox"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        aria-autocomplete="list"
        aria-activedescendant={open && results[index] ? id + index : undefined}
        value={open ? query : (stock?.name ?? '')}
        placeholder="종목명 또는 코드"
        autoComplete="off"
        spellCheck={false}
        onFocus={() => setOpen(true)}
        onClick={() => setOpen(true)}
        onChange={(e) => {
          setQuery(e.target.value)
          setOpen(true)
          setIndex(0)
        }}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing) return
          if (e.key === 'Tab' && !e.shiftKey && (overview || starButton.current)) {
            e.preventDefault()
            const first = starButton.current ?? marketSelect.current
            first?.focus()
          } else if (e.key === 'Enter') {
            if (!open) setOpen(true)
            else if (results[index]) choose(results[index])
          } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault()
            if (open) highlight(index + (e.key === 'ArrowDown' ? 1 : -1))
            else setOpen(true)
          } else if (e.key === 'Escape') ref.current?.blur()
        }}
      />
      {!open && stock && <span>{stock.code}</span>}
      {open && (
        <Floating id={id + '-popup'} anchor={shell} close={close} className="search-results">
          <div className="row wrap search-source">
            <b>
              {quote ? 'KRX 종가' : '예시 종가'} · {day(quote?.time ?? sampleEnd)}
            </b>
            <span className="push" role="status">
              {number(matches.length)}종목{matches.length > results.length && ' · 상위 40개'}
            </span>
            {(codes.size > 0 || onlyStars) && (
              <Button
                ref={starButton}
                size="sm"
                icon="star"
                className="search-watch"
                aria-label="관심 종목에서 검색"
                title="관심 종목에서 검색"
                aria-pressed={onlyStars}
                onKeyDown={(e) => {
                  if (e.key === 'Tab' && e.shiftKey) {
                    e.preventDefault()
                    ref.current?.focus()
                  }
                }}
                onClick={() => {
                  setIndex(0)
                  setOnlyStars(!onlyStars)
                  ref.current?.focus()
                }}
              >
                관심 {codes.size}
              </Button>
            )}
          </div>
          {overview && (
            <>
              <div className="row search-sorts">
                <Select
                  variant="compact"
                  ref={marketSelect}
                  aria-label="순위 시장"
                  value={market}
                  onKeyDown={(e) => {
                    if (e.key === 'Tab' && e.shiftKey && !starButton.current) {
                      e.preventDefault()
                      ref.current?.focus()
                    }
                  }}
                  onChange={(e) => {
                    setMarket(e.target.value as Market)
                    setIndex(0)
                  }}
                >
                  <option value="전체">전체 시장</option>
                  <option>KOSPI</option>
                  <option>KOSDAQ</option>
                </Select>
                <Select
                  variant="compact"
                  aria-label="종목 순위 기준"
                  value={order}
                  onChange={(e) => {
                    setOrder(e.target.value as Order)
                    setIndex(0)
                  }}
                >
                  <option value="기본">기본 순서</option>
                  {rankingKeys.map((key) => (
                    <option key={key} value={key} disabled={!quote && key === '거래대금'}>
                      {key} 상위
                    </option>
                  ))}
                </Select>
              </div>
              <div className="row wrap search-counts">
                <span className="up">상승 {number(overview.counts.up)}</span>
                <span>보합 {number(overview.counts.flat)}</span>
                <span className="down">하락 {number(overview.counts.down)}</span>
                {!!overview.counts.idle && <span>미거래 {number(overview.counts.idle)}</span>}
                {!!overview.counts.missing && <span>미제공 {number(overview.counts.missing)}</span>}
              </div>
            </>
          )}
          <div
            role="listbox"
            id={id}
            aria-label={label}
            key={[term, market, order, onlyStars].join('-')}
          >
            {results.map((s, i) => (
              <Button
                key={s.code}

                role="option"
                tabIndex={-1}
                id={id + i}
                aria-selected={i === index}
                onMouseDown={(e) => e.preventDefault()}
                onClick={(e) => {
                  e.stopPropagation()
                  choose(s)
                }}
              >
                {positions ? (
                  <span className="search-rank">{positions[i]}</span>
                ) : (
                  <Mark stock={s} />
                )}
                <span className="search-name">
                  <b title={s.name}>{s.name}</b>
                  <small>
                    {codes.has(s.code) && (
                      <span className="search-star" title="관심 종목">
                        <Icon name="star" size={11} />
                      </span>
                    )}
                    {s.code} · {s.market}
                  </small>
                </span>
                {overview && <RankValue stock={s} order={order} />}
                <span className="push price">
                  {number(s.price)}
                  {s.quote?.volume === 0 ? (
                    <small>미거래</small>
                  ) : (
                    <small className={tone(listedChange(s))}>{percent(listedChange(s))}</small>
                  )}
                </span>
              </Button>
            ))}
          </div>
          {!results.length && (
            <p className="empty-message">
              {onlyStars
                ? '조건에 맞는 관심 종목이 없어요.'
                : overview
                  ? '해당 시장의 순위 자료가 없어요.'
                  : '일치하는 종목이 없어요.'}
            </p>
          )}
        </Floating>
      )}
    </label>
  )
}
