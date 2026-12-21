import { sampleIndices } from './sampling.ts'
import { useId } from 'react'

type Line = { positions?: readonly number[]; values: readonly number[]; color: string }
type Props = { label: string; lines: readonly Line[]; fill?: boolean }
export function Trend({ label, lines, fill }: Props) {
  const id = useId()
  let min = Infinity,
    max = -Infinity
  for (const { values } of lines)
    for (const v of values) {
      min = Math.min(min, v)
      max = Math.max(max, v)
    }
  if (min === Infinity) return null
  const range = Math.max(0.00001, max - min)
  const path = ({ values: data, positions }: Line) =>
    (positions ? positions.map((_, i) => i) : sampleIndices(data, 400))
      .map(
        (i) =>
          (i ? 'L' : 'M') +
          (
            ((positions?.[i] ?? i) * 400) /
            Math.max(1, positions?.at(-1) ?? data.length - 1)
          ).toFixed(2) +
          ' ' +
          (95 - (90 * (data[i]! - min)) / range).toFixed(2),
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
          <path d={path(primary) + 'L400 100H0Z'} fill={`url(#${id})`} />
        </>
      )}
      {lines.map((line, i) => (
        <path
          key={i}
          d={path(line)}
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
