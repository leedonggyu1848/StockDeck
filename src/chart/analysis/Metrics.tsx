export function Metrics({ rows }: { rows: readonly (readonly [string, string, string?])[] }) {
  return (
    <dl className="analysis-grid">
      {rows.map(([title, value, cls]) => (
        <div key={title}>
          <dt>{title}</dt>
          <dd className={cls}>{value}</dd>
        </div>
      ))}
    </dl>
  )
}
