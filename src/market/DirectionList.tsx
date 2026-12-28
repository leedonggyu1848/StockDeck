import { useState } from 'react'
import { Button, IconButton, Input, Select, Table } from '@/ui'
import { searchStocks, type Listing } from './catalog.ts'
import type { DirectionChanges } from './directionChanges.ts'
import { compactWon, day, number, percent, tone, won } from './format.ts'
import { listedChange } from './rankings.ts'

type Props = {
  data: DirectionChanges
  active: DirectionChanges['cells'][number]
  chart: (stock: Listing, time: number) => void
}
const pageSize = 7

export function DirectionList({ data, active, chart }: Props) {
  const [query, setQuery] = useState('')
  const [page, setPage] = useState(0)
  const { members } = active
  const codes =
    query &&
    new Set(
      searchStocks(
        query,
        members.flatMap((r) => [r.before, r.after]),
      ).map((s) => s.code),
    )
  const rows = codes ? members.filter((r) => codes.has(r.after.code)) : members
  const pages = Math.ceil(rows.length / pageSize)
  const first = page * pageSize

  const value = (stock: Listing, date: number) => {
    const rate = listedChange(stock)
    const label = stock.name + ' ' + day(date) + ' ' + percent(rate) + ' 차트'
    return (
      <td>
        <Button size="sm" title={label} aria-label={label} onClick={() => chart(stock, date)}>
          <b className={tone(rate)}>{percent(rate)}</b>
        </Button>
      </td>
    )
  }
  return (
    <section className="direction-list" aria-label="선택한 등락 방향의 종목">
      <div className="row wrap">
        <h3>
          {active.from} → {active.to} <small>{number(active.count)}종목</small>
        </h3>
        <Input
          type="search"
          aria-label="선택한 방향에서 종목 검색"
          placeholder="종목명 · 코드"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value)
            setPage(0)
          }}
        />
      </div>
      <small>기준일 거래대금 순 · 등락률을 누르면 해당일 차트가 열려요.</small>
      {rows.length ? (
        <>
          <Table aria-label="두 거래일 등락률">
            <thead>
              <tr>
                <th scope="col">종목 · 대금</th>
                <th scope="col">{day(data.base).slice(5)}</th>
                <th scope="col">{day(data.time).slice(5)}</th>
              </tr>
            </thead>
            <tbody>
              {rows.slice(first, first + pageSize).map(({ before, after }) => {
                const old = before.name !== after.name || before.market !== after.market
                return (
                  <tr key={after.code}>
                    <th scope="row">
                      <b title={after.name + ' · ' + after.market}>{after.name}</b>
                      <small title={won(after.quote!.amount)}>
                        {after.code} · {compactWon(after.quote!.amount)}
                      </small>
                      {old && (
                        <small>
                          전일 {before.name} · {before.market}
                        </small>
                      )}
                    </th>
                    {value(before, data.base)}
                    {value(after, data.time)}
                  </tr>
                )
              })}
            </tbody>
          </Table>
          <div className="row wrap">
            <small role="status">
              {number(first + 1)}–{number(Math.min(first + pageSize, rows.length))} /{' '}
              {number(rows.length)}종목
            </small>
            {pages > 1 && (
              <div className="row push">
                <IconButton
                  className="direction-prev"
                  icon="forward"
                  label="이전 종목 페이지"
                  disabled={!page}
                  onClick={() => setPage(page - 1)}
                />
                <Select
                  variant="compact"
                  aria-label="종목 페이지"
                  value={page}
                  onChange={(e) => setPage(Number(e.target.value))}
                >
                  {Array.from({ length: pages }, (_, i) => (
                    <option key={i} value={i}>
                      {i + 1} / {pages}
                    </option>
                  ))}
                </Select>
                <IconButton
                  icon="forward"
                  label="다음 종목 페이지"
                  disabled={page + 1 === pages}
                  onClick={() => setPage(page + 1)}
                />
              </div>
            )}
          </div>
        </>
      ) : (
        <p role="status">해당 방향에 일치하는 종목이 없어요.</p>
      )}
    </section>
  )
}
