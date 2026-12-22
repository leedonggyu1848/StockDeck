import type { ReactNode } from 'react'

export function SeriesLabel({ color, children }: { color?: string; children: ReactNode }) {
  return (
    <span className="series-label">
      {color && <i aria-hidden="true" style={{ background: color }} />}
      {children}
    </span>
  )
}
