import { useMemo, useState } from 'react'
import { Button, Input, Select } from '@/ui'
import { movePoint } from '../ui/movePoint.ts'
import { searchStocks, type Listing } from './catalog.ts'
import { eok, number, tone } from './format.ts'
import {
  leaveOut,
  type Contributions,
  type Contributor,
  type ContributionField,
} from './contributions.ts'
import { averageText, impactText, weightText } from './impactReading.ts'

const orders = ['절댓값 큰 순', '높은 순', '낮은 순', '전일 시총 순'] as const
type Order = (typeof orders)[number]
type Props = { data: Contributions; field: ContributionField; chart: (stock: Listing) => void }

function Detail({ data, field, chart, row }: Props & { row: Contributor }) {
  const without = leaveOut(data, (r) => r === row)
  const n = data.rows.length
  const formula = {
    '시총 가중':
      impactText(row.rate, '%', 3) +
      ' × 전일 시총 비중 ' +
      impactText(100 * row.weight, '%', 3, false),
    '단순 평균': impactText(row.rate, '%', 3) + ' ÷ ' + number(n) + '종목',
    차이:
      '가중 ' +
      impactText(row.impact['시총 가중']) +
      ' − 단순 평균 (' +
      impactText(row.impact['단순 평균']) +
      ')',
  }
  return (
    <section className="impact-detail" aria-live="polite" aria-label="선택 종목 기여도">
      <div className="row wrap">
        <b>{row.stock.name}</b>
        <small>
          {row.stock.market} · {row.stock.code} · 전일 시총 {eok(row.previous.capitalization)}원 (
          {number(row.order)}위)
        </small>
        <Button icon="chart" className="push" size="sm" onClick={() => chart(row.stock)}>
          기준일 차트
        </Button>
      </div>
      <div className="row wrap">
        <span>{formula[field]}</span>
        <b className={tone(row.impact[field])}>≈ {impactText(row.impact[field])}</b>
        {!!without.count && (
          <span className="push">
            이 종목 제외 후 {field}{' '}
            <b className={tone(without.remaining[field])}>
              {averageText(without.remaining[field], field)}
            </b>
          </span>
        )}
      </div>
    </section>
  )
}

function Ranking({ rows, ...props }: Props & { rows: Contributor[] }) {
  const { field } = props
  const [index, setIndex] = useState(0)
  const [limit, setLimit] = useState(40)
  const row = rows[index] ?? rows[0]
  if (!row) return <p role="status">기여도를 계산한 종목 중 검색 결과가 없어요.</p>
  const extent = Math.max(...props.data.rows.map((r) => Math.abs(r.impact[field])), 0.00000001)
  return (
    <>
      <Detail row={row} {...props} />
      <div className="impact-table">
        <div className="impact-row" aria-hidden="true">
          <span>종목</span>
          <span>전일 비중</span>
          <span>등락률</span>
          <span>
            {field === '차이' ? '← 가중이 더 낮게 · 더 높게 →' : '← 하락 기여 · 상승 기여 →'}
          </span>
          <span>기여도 (%p)</span>
        </div>
        <div role="group" aria-label="종목별 기여도 순위">
          {rows.slice(0, limit).map((r, i) => {
            const v = r.impact[field]
            const share = weightText(r.weight)
            const rate = impactText(r.rate, '%', 2)
            const name =
              r.stock.name +
              ' · 전일 비중 ' +
              share +
              ' · 등락률 ' +
              rate +
              ' · ' +
              field +
              ' 기여도 ' +
              impactText(v)
            return (
              <Button
                className="impact-row"
                key={r.stock.code}
                aria-label={name}
                title={name}
                aria-pressed={r === row}
                tabIndex={r === row ? 0 : -1}
                onClick={() => setIndex(i)}
                onKeyDown={(e) => movePoint(e, i, setIndex, 'list')}
              >
                <b>{r.stock.name}</b>
                <span>{share}</span>
                <span className={tone(r.rate)}>{rate}</span>
                <span className="impact-plot" aria-hidden="true">
                  <i
                    className={tone(v)}
                    style={{
                      width: (Math.abs(v) / extent) * 50 + '%',
                      left: v > 0 ? '50%' : undefined,
                      right: v < 0 ? '50%' : undefined,
                    }}
                  />
                </span>
                <b className={tone(v)}>{impactText(v, '')}</b>
              </Button>
            )
          })}
        </div>
        {limit < rows.length && (
          <Button className="impact-more" onClick={() => setLimit(limit + 60)}>
            더 보기 · {number(rows.length - limit)}종목 남음
          </Button>
        )}
      </div>
    </>
  )
}

export function ContributionList(props: Props) {
  const { data, field } = props
  const [query, setQuery] = useState('')
  const [order, setOrder] = useState<Order>(orders[0])
  const rows = useMemo(() => {
    const matches = new Set(
      searchStocks(
        query,
        data.rows.map((r) => r.stock),
      ),
    )
    const list = data.rows.filter((r) => matches.has(r.stock))
    if (order === '전일 시총 순') return list
    return list.sort((a, b) => {
      const x = a.impact[field],
        y = b.impact[field]
      if (order === '높은 순') return y - x
      if (order === '낮은 순') return x - y
      return Math.abs(y) - Math.abs(x)
    })
  }, [data, query, field, order])
  return (
    <>
      <div className="row wrap impact-lookup">
        <b>전체 {field} 기여도</b>
        <Input
          aria-label="기여도 종목 검색"
          type="search"
          placeholder="종목명 · 코드"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <Select
          aria-label="기여도 정렬"
          value={order}
          variant="compact"
          onChange={(e) => setOrder(e.target.value as Order)}
        >
          {orders.map((o) => (
            <option key={o}>{o}</option>
          ))}
        </Select>
        <small className="push">{number(rows.length)}종목 · 검색해도 비중은 그대로예요.</small>
      </div>
      <Ranking key={JSON.stringify([query, field, order])} {...props} rows={rows} />
    </>
  )
}
