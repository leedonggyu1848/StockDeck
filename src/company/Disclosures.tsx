import { Select, Input, Button, Icon, IconButton } from '@/ui'
import { useContext, useLayoutEffect, useRef } from 'react'
import { CurrentVisit, useVisitState } from './visits.tsx'
import { indexForTime } from '../chart/geometry.ts'
import type { Bar } from '../market/series.ts'
import { type Profile, receiptUrl } from '../market/api.ts'
import { hasMoreFilings, resources, today } from '../market/data.ts'
import { day, number } from '../market/format.ts'
import { Notice } from '../market/Notice.tsx'
import { useResource } from '../market/useData.ts'

const current = new Date(today).getUTCFullYear()
const years = Array.from({ length: current - 1999 + 1 }, (_, i) => current - i)
const size = 50

export function Disclosures({
  code,
  profile,
  bars,
  loading: pricesLoading,
  openChart,
}: {
  code: string
  profile: Profile
  bars: readonly Bar[]
  loading: boolean
  openChart: (time: number) => void
}) {
  const [query, setQuery] = useVisitState('query', '')
  const [year, setYear] = useVisitState('year', 0)
  const [limit, setLimit] = useVisitState('limit', size)
  const visit = useContext(CurrentVisit)
  const list = useRef<HTMLElement>(null)
  const search = useRef<HTMLInputElement>(null)
  const stock = resources(code)
  const full = !!year || hasMoreFilings(profile)
  const history = useResource(year ? stock.archive(year) : stock.filings, full)
  const available = history.data?.data ?? (year ? [] : profile.filings)
  const term = query.trim().toLowerCase()
  const filtered = term
    ? available.filter((row) => (row.title + ' ' + row.filer).toLowerCase().includes(term))
    : available
  const loading = full && !history.data
  useLayoutEffect(() => {
    const receipt = visit?.get('filing')
    if (!receipt || !visit || loading) return
    if (document.activeElement === document.body)
      list.current
        ?.querySelector<HTMLButtonElement>('[data-receipt="' + CSS.escape(receipt) + '"]')
        ?.focus({ preventScroll: true })
    visit.set('filing', '')
  }, [visit, loading])
  return (
    <section ref={list}>
      <div className="filing-controls">
        <h3>
          공시{' '}
          <small aria-live="polite">
            {loading && year ? (
              history.error ? (
                '조회 실패'
              ) : (
                '조회 중…'
              )
            ) : (
              <>
                {term && '검색 결과 '}
                {number(filtered.length)}건
                {loading ? ' · 일부 조회됨' : term && ' · 전체 ' + number(available.length) + '건'}
              </>
            )}
          </small>
        </h3>
        <Select
          variant="compact"
          aria-label="공시 조회 기간"
          value={year}
          onChange={(e) => {
            setYear(Number(e.target.value))
            setLimit(size)
          }}
        >
          <option value={0}>최근 1년</option>
          {years.map((n) => (
            <option key={n} value={n}>
              {n}년
            </option>
          ))}
        </Select>
        <div className="filing-query">
          <Icon name="search" size={15} />
          <Input
            ref={search}
            type="search"
            className="filing-search"
            aria-label="공시 검색"
            placeholder="공시명 또는 제출인 검색"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value)
              setLimit(size)
            }}
          />
          {query && (
            <IconButton
              icon="close"
              size={14}
              label="검색어 지우기"
              onClick={() => {
                setQuery('')
                setLimit(size)
                search.current?.focus()
              }}
            />
          )}
        </div>
      </div>
      {full && <Notice state={history} source="OpenDART 전체 공시" />}
      {!loading && !filtered.length && (
        <p>{term ? '일치하는 공시가 없어요.' : '이 기간에 접수된 공시가 없어요.'}</p>
      )}
      {filtered.slice(0, limit).map((f) => {
        const index = indexForTime(bars, f.time, '일')
        const target = index == null ? null : bars[index]
        return (
          <div className="filing-row row" key={f.receipt}>
            <a
              className="filing"
              href={receiptUrl(f.receipt)}
              target="_blank"
              rel="noopener noreferrer"
            >
              <small>
                {day(f.time)} · {f.filer}
              </small>
              <span>{f.title} ↗</span>
            </a>
            {target ? (
              <Button
                className="push"
                icon="chart"
                size="sm"
                aria-label={f.title + ' · ' + day(target.time) + ' 일봉 열기'}
                title={day(f.time) + ' 접수 · ' + day(target.time) + ' 일봉 열기'}
                data-receipt={f.receipt}
                onClick={() => {
                  visit?.set('filing', f.receipt)
                  openChart(f.time)
                }}
              >
                {f.time === target.time ? '차트' : day(target.time) + ' 차트'}
              </Button>
            ) : (
              <small className="push">
                {pricesLoading ? '시세 조회 중' : bars.length ? '시세 기간 밖' : '시세 없음'}
              </small>
            )}
          </div>
        )
      })}
      {filtered.length > limit && (
        <Button className="more-filings" onClick={() => setLimit((n) => n + size)}>
          공시 더 보기 · {number(filtered.length - limit)}건 남음
        </Button>
      )}
    </section>
  )
}
