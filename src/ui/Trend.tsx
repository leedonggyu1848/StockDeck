import { useId } from 'react'

type Line = { values: readonly number[]; color: string }
type Props = { label: string; lines: readonly Line[]; fill?: boolean }
export function Trend({ label, lines, fill }: Props) {
  const id = useId()
  const values = lines.flatMap((l) => l.values)
  if (!values.length) return null
  const min = Math.min(...values)
  const range = Math.max(0.00001, Math.max(...values) - min)
  const path = (data: readonly number[]) =>
    data
      .map(
        (v, i) =>
          (i ? 'L' : 'M') +
          ((i * 400) / Math.max(1, data.length - 1)).toFixed(2) +
          ' ' +
          (95 - (90 * (v - min)) / range).toFixed(2),
      )
      .join('')
  const primary = lines[0]
  return (
    <svg
      viewBox="0 0 400 100"
      preserveAspectRatio="none"
      role="img"
      aria-label={label}
      width="100%"
      height="100%"
    >
      {fill && primary && (
        <>
          <defs>
            <linearGradient id={id} x1="0" x2="0" y1="0" y2="1">
              <stop offset="0%" stopColor={primary.color} stopOpacity=".21" />
              <stop offset="100%" stopColor={primary.color} stopOpacity="0" />
            </linearGradient>
          </defs>
          <path d={path(primary.values) + 'L400 100H0Z'} fill={`url(#${id})`} />
        </>
      )}
      {lines.map((line, i) => (
        <path
          key={i}
          d={path(line.values)}
          fill="none"
          vectorEffect="non-scaling-stroke"
          stroke={line.color}
          strokeWidth={1.8}
          strokeLinejoin="round"
        />
      ))}
    </svg>
  )
}
