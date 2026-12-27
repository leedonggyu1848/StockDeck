import type { ReactNode } from 'react'
import { Button, Input, Segmented, Select } from '@/ui'
import type { CapGroup } from './size.ts'
import { live } from './mode.ts'
import { limits } from './breadth.ts'
import { rankingKeys, type Ranking } from './rankings.ts'
import { comparisons, conditions, type Comparison, type Condition } from './activity.ts'

export type ListOptions = {
  table: '당일 시세' | '기간 비교'
  sort: Comparison
  ascending: boolean
  order: Ranking
  filter: Condition
  query: string
  onlyStars: boolean
  band: number | null
  size: CapGroup | null
}

export const listDefaults: ListOptions = {
  table: '당일 시세',
  sort: '20일 등락률',
  ascending: false,
  order: live ? '거래대금' : '시가총액',
  filter: '모든 종목',
  query: '',
  onlyStars: false,
  band: null,
  size: null,
}

export function MarketFilters({
  options,
  change,
  watchCount,
  showAllMarkets,
  comparing,
  toggleCompare,
  children,
}: {
  options: ListOptions
  change: (next: Partial<ListOptions>) => void
  watchCount: number
  showAllMarkets: () => void
  comparing: boolean
  toggleCompare: () => void
  children: ReactNode
}) {
  const { table, sort, ascending, filter, order, query, onlyStars, band, size } = options
  const compare = table === '기간 비교'
  const applied =
    !!query || onlyStars || size !== null || band !== null || (compare && filter !== '모든 종목')
  const clear = {
    query: '',
    band: null,
    size: null,
    filter: '모든 종목' as const,
    onlyStars: false,
  }
  return (
    <div className="board-filters row wrap">
      {live && (
        <Segmented
          label="종목 목록 보기"
          options={['당일 시세', '기간 비교'] as const}
          value={table}
          onChange={(table) => change({ table })}
        />
      )}
      <Button
        className="watch-toggle"
        icon="star"
        aria-label="관심 종목만 보기"
        aria-pressed={onlyStars}
        onClick={() => {
          change({ ...clear, onlyStars: !onlyStars })
          showAllMarkets()
        }}
      >
        관심 {watchCount}
      </Button>
      <Button
        icon="compare"
        className="watch-toggle"
        aria-pressed={comparing}
        onClick={toggleCompare}
      >
        {live ? '종목 비교' : '차트 비교'}
      </Button>
      {children}
      <Input
        aria-label="시장 목록 검색"
        className="push"
        placeholder="종목명 · 초성 · 코드"
        type="search"
        value={query}
        onChange={(event) => change({ query: event.target.value })}
      />
      {!compare && (
        <Select
          aria-label="시장 목록 정렬"
          value={order}
          onChange={(e) => change({ order: e.target.value as Ranking })}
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
      {(applied || compare) && (
        <div className="board-conditions row wrap">
          {size && (
            <Button
              icon="close"
              size="sm"
              aria-label="시가총액 필터 해제"
              onClick={() => change({ size: null })}
            >
              {size}
            </Button>
          )}
          {band !== null && (
            <Button
              size="sm"
              icon="close"
              aria-label="등락률 필터 해제"
              onClick={() => change({ band: null })}
            >
              {limits[band]}
            </Button>
          )}
          {compare && (
            <Select
              label="비교 조건"
              value={filter}
              onChange={(e) => change({ filter: e.target.value as Condition })}
            >
              {conditions.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </Select>
          )}
          {applied && (
            <Button icon="reset" size="sm" onClick={() => change(clear)}>
              조건 초기화
            </Button>
          )}
          {compare && (
            <div className="row push">
              <Select
                label="비교 정렬"
                value={sort}
                onChange={(e) => change({ sort: e.target.value as Comparison })}
              >
                {comparisons.map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </Select>
              <Button
                aria-label={ascending ? '오름차순' : '내림차순'}
                icon={ascending ? 'up' : 'down'}
                onClick={() => change({ ascending: !ascending })}
              >
                {ascending ? '낮은 순' : '높은 순'}
              </Button>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
