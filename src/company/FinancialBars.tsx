import { number } from '../market/format.ts'

type Entry = { label: string; value: number | null }

export function FinancialBars({ entries }: { entries: Entry[] }) {
  const values = entries.map(({ value }) => value ?? 0)
  const max = Math.max(0, ...values)
  const min = Math.min(0, ...values)
  const position = (value: number) => (max === min ? 50 : (100 * (max - value)) / (max - min))
  const zero = position(0)
  return (
    <div className="financial-bars">
      {entries.map(({ label, value }) => {
        const end = position(value ?? 0)
        const negative = value != null && value < 0
        const text = value == null ? '—' : number(value)
        return (
          <div className="financial-column" key={label}>
            <div className={'financial-plot' + (negative ? ' negative' : '')}>
              <span className="financial-zero" style={{ top: zero + '%' }} />
              {value != null && value !== 0 && (
                <i style={{ top: Math.min(zero, end) + '%', height: Math.abs(zero - end) + '%' }} />
              )}
              <small style={{ top: end + '%' }}>{text}</small>
            </div>
            <span>{label}</span>
          </div>
        )
      })}
    </div>
  )
}
