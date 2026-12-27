import { AnnualDetails } from './AnnualDetails.tsx'
import { useState, type ChangeEvent } from 'react'
import { Select, Segmented } from '@/ui'
import { day, number, tone } from '../market/format.ts'
import { receiptUrl } from '../market/api.ts'
import { earningsChange, previousReport, type Report, type Basis } from './earningsComparison.ts'
import './earnings.css'

const label = (r: Report) => r.year + '년' + (r.quarter ? ' ' + r.quarter + '분기' : '')
const fields = [
  ['sales', '매출액'],
  ['profit', '영업이익'],
  ['net', '순이익'],
  ['margin', '영업이익률'],
] as const

function ReportLink({ row }: { row: Report }) {
  return (
    <a
      href={receiptUrl(row.receipt)}
      target="_blank"
      rel="noopener noreferrer"
      title={day(row.time) + ' 기준 · 보고서 열기'}
    >
      {label(row)} ↗
    </a>
  )
}

export function EarningsComparison({ rows, rolling }: { rows: Report[]; rolling: boolean }) {
  const [selected, setSelected] = useState('')
  const [basis, setBasis] = useState<Basis>('전년 동기')
  const current = rows.find((r) => label(r) === selected) ?? rows.at(-1)!
  const prior = previousReport(rows, current, basis)
  const basisLabel = current.quarter ? basis : '전년'
  const accounting = current.consolidated ? '연결' : '별도'
  return (
    <section className="earnings-comparison" aria-label="실적 변화">
      <div className="row wrap">
        <b>실적 변화</b>
        <Select
          variant="compact"
          aria-label="비교할 실적"
          value={selected}
          onChange={(e: ChangeEvent<HTMLSelectElement>) => setSelected(e.target.value)}
        >
          <option value="">최신 · {label(rows.at(-1)!)}</option>
          {rows
            .slice(0, -1)
            .reverse()
            .map((r) => (
              <option key={label(r)}>{label(r)}</option>
            ))}
        </Select>
        {current.quarter && !rolling && (
          <Segmented
            label="비교할 기간"
            options={['전년 동기', '직전 분기'] as const}
            value={basis}
            onChange={setBasis}
          />
        )}
      </div>
      {!prior ? (
        <p>{basisLabel} 자료가 없어 증감을 계산할 수 없어요.</p>
      ) : prior.consolidated !== current.consolidated ? (
        <p>{basisLabel}와 연결·별도 기준이 달라 증감을 계산하지 않았어요.</p>
      ) : (
        <>
          <div className="row wrap earnings-dates">
            <ReportLink row={prior} />
            <span>→</span>
            <ReportLink row={current} />
            <span className="push">
              {accounting} · {basisLabel} 대비
            </span>
          </div>
          <dl>
            {fields.map(([field, name]) => {
              const before = prior[field],
                after = current[field]
              const margin = field === 'margin'
              const change = earningsChange(after, before, field === 'net' ? 'profit' : field)
              const amount = (v: number | null) =>
                v == null ? '—' : margin ? v.toFixed(2) + '%' : number(v) + '억'
              return (
                <div key={field}>
                  <dt>{name}</dt>
                  <dd className="earnings-pair">
                    <span>{amount(before)}</span>
                    <span aria-hidden="true">→</span>
                    <b>{amount(after)}</b>
                  </dd>
                  <dd className={tone(change?.diff ?? 0)}>
                    <b>{change?.label ?? '—'}</b>
                    {change && !margin && change.diff !== 0 && (
                      <small>
                        {change.diff > 0 ? '+' : ''}
                        {Math.abs(change.diff) < 1 ? change.diff.toFixed(2) : number(change.diff)}억
                      </small>
                    )}
                  </dd>
                </div>
              )
            })}
          </dl>
          {rolling && (
            <small>각 분기까지의 4분기 합계예요. 링크는 마지막 분기 보고서를 열어요.</small>
          )}
        </>
      )}
      {!current.quarter && <AnnualDetails report={current} />}
    </section>
  )
}
