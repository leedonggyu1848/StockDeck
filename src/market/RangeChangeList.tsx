import { useMemo, useState } from 'react'
import { Button, Input, Table } from '@/ui'
import { searchStocks, type Listing } from './catalog.ts'
import { day, number } from './format.ts'
import { rangeText, type NumericField } from './numericFilters.ts'
import { changeValue, type ChangeGroup, type RangeChange } from './rangeChanges.ts'

type Props = {
  group: ChangeGroup
  rows: RangeChange[]
  previous: number
  time: number
  chart: (stock: Listing, time: number) => void
}
type Cell = RangeChange['before']['metrics'][number]

function Value({ metric: m }: { metric: Cell }) {
  if (!Number.isFinite(m.value))
    return (
      <td>
        —<small>자료 부족</small>
      </td>
    )
  const { exact, label } = changeValue(m.value, m.range)
  return (
    <td title={exact}>
      {label}
      <small data-failed={m.result !== '충족'}>{m.result}</small>
    </td>
  )
}

function Detail({
  row,
  previous,
  time,
  chart,
}: Pick<Props, 'time' | 'previous' | 'chart'> & { row: RangeChange }) {
  const { before, after, stock } = row
  const renamed =
    before.stock &&
    after.stock &&
    (before.stock.name !== after.stock.name || before.stock.market !== after.stock.market)
  const open = (review: RangeChange['before'], date: number, label: string) => (
    <Button
      icon="chart"
      size="sm"
      disabled={!review.stock?.quote?.volume}
      onClick={() => review.stock && chart(review.stock, date)}
      title={day(date) + ' KRX 원주가 일봉'}
    >
      {label} 차트
    </Button>
  )
  return (
    <section className="change-detail" aria-label="날짜별 판정">
      <div aria-live="polite">
        <h3>
          {stock.name}{' '}
          <small>
            {stock.market} · {stock.code}
          </small>
        </h3>
        {renamed && (
          <small>
            이전 이름·시장 {before.stock!.name} · {before.stock!.market}
          </small>
        )}
        {row.group === '비교 보류' && (
          <b>
            {before.issue
              ? '이전일 ' + before.issue + ' · 기준일 일치'
              : '이전일 일치 · 기준일 ' + after.issue}
          </b>
        )}
      </div>
      <Table aria-label={stock.name + ' 조건별 변화'}>
        <thead>
          <tr>
            <th scope="col">수치 조건</th>
            <th scope="col">{day(previous).slice(5)}</th>
            <th scope="col">{day(time).slice(5)}</th>
          </tr>
        </thead>
        <tbody>
          {after.metrics.map((m, i) => (
            <tr key={m.range.field}>
              <th scope="row">
                {m.range.field}
                <small>{rangeText(m.range).slice(m.range.field.length + 1)}</small>
              </th>
              <Value metric={before.metrics[i]!} />
              <Value metric={m} />
            </tr>
          ))}
        </tbody>
      </Table>
      <div className="row wrap">
        {open(before, previous, '이전일')}
        {open(after, time, '기준일')}
      </div>
    </section>
  )
}

function reason(row: RangeChange) {
  if (row.before.issue) return '이전일 ' + row.before.issue
  if (row.after.issue) return '기준일 ' + row.after.issue
  const failed = [...row.before.failed, ...row.after.failed]
  if (!failed.length) return row.code
  return failed[0]!.range.field + (failed.length > 1 ? ' 외 ' + (failed.length - 1) : '')
}

function Members({ rows, ...props }: Omit<Props, 'group'>) {
  const [selected, setSelected] = useState('')
  const [limit, setLimit] = useState(40)
  const row = rows.find((r) => r.code === selected) ?? rows[0]
  if (!row) return <p role="status">일치하는 종목이 없어요.</p>
  return (
    <div className="change-members">
      <div className="change-names" role="group" aria-label="종목별 변화">
        {rows.slice(0, limit).map((r) => (
          <Button
            key={r.code}
            aria-pressed={r === row}
            onClick={() => setSelected(r.code)}
            aria-label={r.stock.name + ' ' + r.code + ' 변화 보기'}
          >
            <b>{r.stock.name}</b>
            <small>{reason(r)}</small>
          </Button>
        ))}
        {limit < rows.length && (
          <Button onClick={() => setLimit(limit + 50)}>
            더 보기 · {number(rows.length - limit)}개 남음
          </Button>
        )}
      </div>
      <Detail row={row} {...props} />
    </div>
  )
}

export function RangeChangeList({ rows, group, ...props }: Props) {
  const [field, setField] = useState<NumericField | null>(null)
  const [query, setQuery] = useState('')
  const target = group === '새로 충족' ? 'before' : group === '조건 이탈' ? 'after' : null
  const causes = useMemo(() => {
    const counts = new Map<NumericField, number>()
    if (target)
      for (const row of rows) {
        for (const m of row[target].failed)
          counts.set(m.range.field, (counts.get(m.range.field) ?? 0) + 1)
      }
    return [...counts].sort((a, b) => b[1] - a[1])
  }, [target, rows])
  const filtered = useMemo(() => {
    const list =
      target && field
        ? rows.filter((r) => r[target].failed.some((m) => m.range.field === field))
        : rows
    if (!query) return list
    const byCode = new Set(
      searchStocks(
        query,
        list.flatMap((r) => [
          r.stock,
          ...(r.before.stock && r.before.stock !== r.stock ? [r.before.stock] : []),
        ]),
      ).map((s) => s.code),
    )
    return list.filter((r) => byCode.has(r.code))
  }, [rows, field, target, query])
  return (
    <>
      {!!causes.length && (
        <div className="change-causes row wrap" role="group" aria-label="미충족 조건">
          <small>{target === 'before' ? '이전일' : '기준일'} 미충족</small>
          {causes.map(([name, count]) => (
            <Button
              key={name}
              size="sm"
              onClick={() => setField(field === name ? null : name)}
              aria-pressed={field === name}
            >
              {name} {number(count)}
            </Button>
          ))}
          {causes.length > 1 && <small>중복 집계</small>}
        </div>
      )}
      <div className="row wrap">
        <Input
          type="search"
          aria-label="구분 안에서 종목 검색"
          placeholder="종목명 · 코드"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <b role="status">
          {group} {number(filtered.length)}종목
        </b>
      </div>
      <Members key={JSON.stringify([field, query])} rows={filtered} {...props} />
    </>
  )
}
