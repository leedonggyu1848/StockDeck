import type { ReactNode } from 'react'
import { Table } from '@/ui'
import { tone } from './format.ts'
import { comparisonScale, exactAmount, measurement, type Measure } from './comparison.ts'
import type { Listing } from './catalog.ts'

export function MeasureTable({
  stocks,
  rows,
  label,
  showBars = true,
  children,
}: {
  stocks: Listing[]
  rows: Measure[]
  label: string
  showBars?: boolean
  children?: ReactNode
}) {
  const common = rows.every((r) => r.unit === 'perHundred')
    ? rows.flatMap((r) => r.values)
    : undefined
  return (
    <div
      className="measure-scroll"
      role="region"
      aria-label={label + ' 스크롤'}
      // 키보드로 가로·세로 스크롤을 조작할 수 있도록 포커스를 받는다.
      // oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex
      tabIndex={0}
    >
      <Table
        variant="compact"
        aria-label={label}
        style={{ minWidth: 'calc(var(--measure-width) * ' + (stocks.length + 1) + ')' }}
      >
        <thead>
          <tr>
            <th scope="col">비교 항목</th>
            {stocks.map((s) => (
              <th scope="col" key={s.code}>
                <b>{s.name}</b>
                <small>
                  {s.market} · {s.code}
                </small>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {children}
          {rows.map((row) => {
            const scale = comparisonScale(row, common)
            const comparable = showBars && row.values.filter(Number.isFinite).length > 1
            return (
              <tr key={row.name}>
                <th scope="row">
                  {row.name}
                  {row.note && <small>{row.note}</small>}
                </th>
                {row.values.map((value, i) => {
                  const bar = scale.bars[i]
                  return (
                    <td
                      key={stocks[i]!.code}
                      className={scale.centered ? tone(value) : ''}
                      title={exactAmount(value, row.unit)}
                    >
                      <b>{measurement(value, row.unit)}</b>
                      {comparable && bar && row.unit !== 'price' && row.unit !== 'perShare' && (
                        <span
                          aria-hidden="true"
                          className={scale.centered ? 'measure-bar signed-bar' : 'measure-bar'}
                        >
                          <i style={bar} />
                        </span>
                      )}
                    </td>
                  )
                })}
              </tr>
            )
          })}
        </tbody>
      </Table>
    </div>
  )
}
