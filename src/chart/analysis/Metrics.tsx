import type { ReactNode } from 'react'

export function Metrics({
  rows,
  className = '',
}: {
  rows: readonly (readonly [string, ReactNode, string?])[]
  className?: string
}) {
  return (
    <dl className={('analysis-grid ' + className).trim()}>
      {rows.map(([title, value, cls]) => (
        <div key={title}>
          <dt>{title}</dt>
          <dd className={cls}>{value}</dd>
        </div>
      ))}
    </dl>
  )
}
