import { useVisitState } from './visits.tsx'
import { Button } from '@/ui'
import { tone } from '../market/format.ts'
import type { Report } from './earningsComparison.ts'
import { profitBridge } from './profitBridge.ts'
import './profit.css'

const digits = new Intl.NumberFormat('ko-KR', { maximumFractionDigits: 2 })
function amount(value: number, signed = false) {
  const sign = value < 0 ? '-' : signed && value > 0 ? '+' : ''
  const absolute = Math.abs(value)
  if (absolute > 0 && absolute < 0.005) return sign + digits.format(absolute * 10000) + '만'
  return sign + digits.format(absolute) + '억'
}
const percent = (rate: number) => (rate * 100).toFixed(2) + '%'

export function ProfitSteps({ prior, current }: { prior: Report; current: Report }) {
  const [focus, setFocus] = useVisitState('profitStep', 1)
  const [open, setOpen] = useVisitState('profitOpen', false)
  const b = profitBridge(prior, current)
  if (!b) return null
  const rows = [
    {
      title: '이전 영업이익률',
      expression: amount(b.oldProfit) + ' ÷ ' + amount(b.oldSales) + ' ≈ ' + percent(b.priorMargin),
      text: '이전 영업이익을 이전 매출로 나눈 이익률이에요.',
    },
    {
      title: '매출만 달라진 경우',
      expression:
        amount(b.sales - b.oldSales, true) +
        ' × ' +
        percent(b.priorMargin) +
        ' ≈ ' +
        amount(b.salesEffect, true),
      text:
        '이전 이익률을 유지하고 매출만 바꾸면 영업이익은 ' + amount(b.atPriorMargin) + '원이에요.',
    },
    {
      title: '이번 매출에 이익률 변화 적용',
      expression:
        amount(b.sales) +
        ' × (' +
        percent(b.margin) +
        ' − ' +
        percent(b.priorMargin) +
        ') ≈ ' +
        amount(b.marginEffect, true),
      text: '매출만 바꾼 값과 이번 영업이익의 차이예요. 매출과 이익률이 함께 변한 부분도 여기에 들어가요.',
    },
    {
      title: '두 변화분의 합계',
      expression:
        amount(b.salesEffect, true) +
        ' + (' +
        amount(b.marginEffect, true) +
        ') ≈ ' +
        amount(b.change, true),
      text: '이전 영업이익에 두 변화분을 더하면 이번 영업이익 ' + amount(b.profit) + '원이 돼요.',
    },
  ]
  const step = rows[focus]!
  return (
    <details className="profit-steps" open={open} onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>영업이익 변화 나눠 보기</summary>
      <div className="profit-description">
        매출 100원당 영업이익
        <b>
          {(b.priorMargin * 100).toFixed(2)}원 → {(b.margin * 100).toFixed(2)}원
        </b>
      </div>
      <div className="profit-graph" role="group" aria-label="영업이익 증감 계산">
        {b.steps.map((s, i) => {
          const value = amount(s.value, s.delta)
          return (
            <Button
              key={s.label}
              aria-label={s.label + ' ' + value + ' · 계산 보기'}
              aria-pressed={focus === i}
              onClick={() => setFocus(i)}
            >
              <span>{s.label}</span>
              <span className="profit-track" aria-hidden="true">
                <i className="profit-zero" style={{ left: b.zero + '%' }} />
                <i
                  className={'profit-fill ' + (s.delta ? tone(s.value) : '')}
                  style={{ left: s.left + '%', width: s.width + '%' }}
                />
                {i < b.steps.length - 1 && (
                  <i className="profit-end" style={{ left: s.end + '%' }} />
                )}
              </span>
              <b className={s.delta ? tone(s.value) : ''}>{value}</b>
            </Button>
          )
        })}
      </div>
      <div aria-live="polite" className="profit-note">
        <b>{step.title}</b>
        <span>{step.expression}</span>
        <span>{step.text}</span>
      </div>
      <small>
        막대를 누르면 계산 과정을 볼 수 있어요. 매출을 먼저 바꿔 본 산술 비교예요. 계산에는 반올림
        전 이익률을 사용해요.
      </small>
    </details>
  )
}
