import { movePoint } from '../ui/movePoint.ts'
import { Button } from '@/ui'
import { number } from '../market/format.ts'

type Entry = { label: string; value: number | null; text?: string; title?: string }
type Choice = { index: number; select: (i: number) => void }

export function FinancialBars({ entries, choice }: { entries: Entry[]; choice?: Choice }) {
  const values = entries.map(({ value }) => value ?? 0)
  const max = Math.max(0, ...values)
  const min = Math.min(0, ...values)
  const position = (value: number) => (max === min ? 50 : (100 * (max - value)) / (max - min))
  const zero = position(0)
  return (
    <div className="financial-bars">
      {entries.map(({ label, value, text, title }, i) => {
        const end = position(value ?? 0)
        const negative = value != null && value < 0
        const content = (
          <>
            <span className={'financial-plot' + (negative ? ' negative' : '')}>
              <span className="financial-zero" style={{ top: zero + '%' }} />
              {value != null && value !== 0 && (
                <i style={{ top: Math.min(zero, end) + '%', height: Math.abs(zero - end) + '%' }} />
              )}
              <small style={{ top: end + '%' }}>
                {text ?? (value == null ? '—' : number(value))}
              </small>
            </span>
            <span>{label}</span>
          </>
        )
        if (!choice)
          return (
            <div className="financial-column" key={label}>
              {content}
            </div>
          )
        return (
          <Button
            key={label}
            className="financial-column"
            tabIndex={i === choice.index ? 0 : -1}
            aria-pressed={i === choice.index}
            aria-label={title}
            title={title}
            onClick={() => choice.select(i)}
            onKeyDown={(e) => movePoint(e, i, choice.select)}
          >
            {content}
          </Button>
        )
      })}
    </div>
  )
}
