import { useLayoutEffect, useRef } from 'react'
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

export function FinancialHistory({
  entries,
  choice,
  label,
}: {
  entries: Entry[]
  choice: Choice
  label: string
}) {
  const scroll = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const area = scroll.current
    const column = area?.querySelector<HTMLElement>('[aria-pressed=true]')
    if (!area || !column) return
    function reveal(view: HTMLElement, active: HTMLElement) {
      const minWidth = Math.max(82, Number.parseFloat(getComputedStyle(view).fontSize) * 6.3)
      const n = Math.max(1, Math.floor(view.clientWidth / minWidth))
      view.style.setProperty('--column-width', view.clientWidth / n + 'px')
      const left = active.offsetLeft
      const right = left + active.offsetWidth
      if (left < view.scrollLeft) view.scrollLeft = left
      else if (right > view.scrollLeft + view.clientWidth)
        view.scrollLeft = right - view.clientWidth
    }
    reveal(area, column)
    const observer = new ResizeObserver(() => reveal(area, column))
    observer.observe(area)
    return () => observer.disconnect()
  }, [entries.length, choice.index, label])

  return (
    <div className="income-history" ref={scroll} role="region" aria-label={label}>
      <FinancialBars entries={entries} choice={choice} />
    </div>
  )
}
