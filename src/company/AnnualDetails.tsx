import type { Annual } from '../market/api.ts'
import { number } from '../market/format.ts'
import { useVisitState } from './visits.tsx'
import { Metrics } from './Metrics.tsx'
import { cashSummary } from './earningsComparison.ts'

type Value = number | null | undefined
const amount = (v: Value) =>
  v == null ? '—' : (v !== 0 && Math.abs(v) < 1 ? v.toFixed(2) : number(v)) + '억'
const precise = (v: Value) =>
  v == null ? '—' : v.toLocaleString('ko-KR', { maximumFractionDigits: 2 }) + '억'
const ratio = (v: Value) => (v == null ? '—' : v.toFixed(1) + '%')
const signed = (v: Value) => (v != null && v > 0 ? '+' : '') + amount(v)

export function AnnualDetails({ report }: { report: Pick<Annual, 'year' | 'details' | 'net'> }) {
  const [open, setOpen] = useVisitState('cashOpen', false)
  const d = report.details
  if (!d) return null
  const flows = [
    ['영업활동', d.operating],
    ['투자활동', d.investing],
    ['재무활동', d.financing],
  ] as const
  const max = Math.max(1, ...flows.map(([, v]) => Math.abs(v ?? 0)))
  const { free, liabilityRatio } = cashSummary(d)
  return (
    <details className="annual-details" open={open} onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>{report.year}년 현금흐름과 재무상태</summary>
      <div className="annual-columns">
        <div>
          <h4>
            활동별 현금흐름 <small>← 유출 · 유입 →</small>
          </h4>
          {flows.map(([name, v]) => (
            <div className="annual-flow" key={name}>
              <span>{name}</span>
              <i aria-hidden="true">
                {v != null && (
                  <i
                    style={{
                      width: (50 * Math.abs(v)) / max + '%',
                      left: v > 0 ? '50%' : undefined,
                      right: v < 0 ? '50%' : undefined,
                      background: v > 0 ? 'var(--mint)' : 'var(--gold)',
                    }}
                  />
                )}
              </i>
              <b>{signed(v)}</b>
            </div>
          ))}
          <div className="cash-formula">
            <div>
              영업현금흐름 <b>{precise(d.operating)}</b>
            </div>
            <div>
              − 유형자산 취득 <b>{precise(d.capex)}</b>
            </div>
            <div>
              잉여현금흐름 <b>{precise(free)}</b>
            </div>
          </div>
          <small>
            영업으로 들어오고 나간 현금에서 유형자산 취득액을 뺀 값이에요. 투자활동 전체를 한 번 더
            빼지 않아요.
          </small>
        </div>
        <div>
          <h4>기말 재무상태</h4>
          <Metrics
            items={[
              ['자산', amount(d.assets)],
              ['부채', amount(d.liabilities)],
              ['자본', amount(d.equity)],
              ['현금성자산', amount(d.cash)],
              ['부채비율', ratio(liabilityRatio)],
              ['유동비율', ratio(d.currentRatio)],
            ]}
          />
          <p>
            부채비율은 자본 대비 부채, 유동비율은 유동부채 대비 유동자산의 비율이에요. 자본이 0
            이하이면 부채비율을 표시하지 않아요.
          </p>
          <h4>이익과 현금</h4>
          <Metrics
            items={[
              ['순이익', amount(report.net)],
              ['영업현금흐름', amount(d.operating)],
            ]}
          />
          <p>
            순이익에는 감가상각처럼 현금이 나가지 않는 비용도 반영돼요. 매출 발생과 대금 회수 시점도
            다를 수 있어요.
          </p>
        </div>
      </div>
    </details>
  )
}
