import { Select, Input, Button, Icon, IconButton } from '@/ui'
import { useContext, useLayoutEffect, useMemo, useRef } from 'react'
import { CurrentVisit, useVisitState } from './visits.tsx'
import { indexForTime } from '../chart/geometry.ts'
import type { Bar } from '../market/series.ts'
import type { Profile } from '../market/api.ts'
import { CsvButton } from '../market/CsvButton.tsx'
import { filingList, filingTopics, filingsCsv, indexFilings } from './filingList.ts'
import { FilingWindow } from './FilingWindow.tsx'
import { FilingRow } from './FilingRow.tsx'
import './filings.css'
import { hasMoreFilings, resources, today } from '../market/data.ts'
import { day, number } from '../market/format.ts'
import { Notice } from '../market/Notice.tsx'
import { useResource } from '../market/useData.ts'

const current = new Date(today).getUTCFullYear()
const years = Array.from({ length: current - 1999 + 1 }, (_, i) => current - i)
const size = 50
const empty: Profile['filings'] = []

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
  openChart: (time: number, kind?: '시장 기준일') => void
}) {
  const [eventOpen, setEventOpen] = useVisitState('eventOpen', false)
  const [query, setQuery] = useVisitState('query', '')
  const [year, setYear] = useVisitState('year', 0)
  const [topic, setTopic] = useVisitState('filingTopic', '전체')
  const [shown, setShown] = useVisitState('filingShown', {})
  const [limit, setLimit] = useVisitState('limit', size)
  const visit = useContext(CurrentVisit)
  const list = useRef<HTMLElement>(null)
  const search = useRef<HTMLInputElement>(null)
  const stock = resources(code)
  const full = !!year || hasMoreFilings(profile)
  const history = useResource(year ? stock.archive(year) : stock.filings, full)
  const available = history.data?.data ?? (year ? empty : profile.filings)
  const term = query.trim()
  const index = useMemo(() => indexFilings(available), [available])
  const {
    rows: filtered,
    groups,
    counts,
    matches,
  } = useMemo(() => filingList(index, query, topic), [index, query, topic])
  const activeTopic = filingTopics.find((t) => t.name === topic)
  const narrowed = !!term || !!activeTopic
  function resetList() {
    setLimit(size)
    setShown({})
  }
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
                {narrowed && '검색 결과 '}
                {number(filtered.length)}건
                {loading
                  ? ' · 일부 조회됨'
                  : narrowed && ' · 전체 ' + number(available.length) + '건'}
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
            resetList()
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
              resetList()
            }}
          />
          {query && (
            <IconButton
              icon="close"
              size={14}
              label="검색어 지우기"
              onClick={() => {
                setQuery('')
                resetList()
                search.current?.focus()
              }}
            />
          )}
        </div>
      </div>
      <div className="row wrap filing-tools">
        <Select
          aria-label="공시 주제"
          variant="compact"
          value={topic}
          onChange={(e) => {
            setTopic(filingTopics.find((t) => t.name === e.target.value)?.name ?? '전체')
            resetList()
          }}
        >
          <option value="전체">전체 주제 · {number(matches)}</option>
          {filingTopics.map(({ name }) => (
            <option key={name} value={name}>
              {name} · {number(counts.get(name) ?? 0)}
            </option>
          ))}
        </Select>
        <Button
          size="sm"
          icon="chart"
          disabled={loading || !filtered.length}
          onClick={() => setEventOpen(true)}
        >
          공시 전후 시세
        </Button>
        <CsvButton
          label="공시 목록"
          title="현재 조건에 맞는 개별 공시와 원문 주소를 모두 저장해요."
          disabled={loading || !filtered.length}
          filename={
            'StockDeck-' +
            code +
            '-' +
            (year ? year + '년' : '최근1년') +
            '-공시-' +
            filtered.length +
            '건.csv'
          }
          contents={() => filingsCsv(code, filtered)}
        />
      </div>
      {eventOpen && (
        <FilingWindow
          code={code}
          name={profile.name}
          filters={[year ? year + '년' : '최근 1년', activeTopic?.name, term]
            .filter(Boolean)
            .join(' · ')}
          filings={filtered}
          close={() => setEventOpen(false)}
          openChart={(time) => {
            setEventOpen(false)
            openChart(time, '시장 기준일')
          }}
        />
      )}
      {activeTopic && (
        <div className="filing-topic">
          <Button
            size="sm"
            icon="close"
            onClick={() => {
              setTopic('전체')
              resetList()
            }}
          >
            주제 해제
          </Button>
          <small>
            공시명에 {activeTopic.words.join(' · ')} 중 하나가 들어간 공시예요. 주제는 겹칠 수
            있어요.
          </small>
        </div>
      )}
      {full && <Notice state={history} source="OpenDART 전체 공시" />}
      {!loading && !filtered.length && (
        <p>{narrowed ? '일치하는 공시가 없어요.' : '이 기간에 접수된 공시가 없어요.'}</p>
      )}
      {filtered.length > groups.length && (
        <small className="filing-help">
          같은 날 같은 제목의 공시를 묶어 {number(groups.length)}줄로 표시해요. 제목을 눌러 개별
          원문을 볼 수 있어요.
        </small>
      )}
      {groups.slice(0, limit).map((group) => {
        const f = group.first
        const i = indexForTime(bars, f.time, '일')
        const target = i == null ? null : bars[i]
        return (
          <FilingRow
            key={f.receipt}
            group={group}
            shown={shown[f.receipt] ?? 0}
            setShown={(n) => setShown({ ...shown, [f.receipt]: n })}
          >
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
          </FilingRow>
        )
      })}
      {groups.length > limit && (
        <Button className="more-filings" onClick={() => setLimit((n) => n + size)}>
          공시 더 보기 · {number(groups.length - limit)}
          {groups.length === filtered.length ? '건' : '줄'} 남음
        </Button>
      )}
    </section>
  )
}
