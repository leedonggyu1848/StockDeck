import { changeAt, normalize, type Key, type Point } from './indicators.ts'

export function comparisonRows(rows: Point[], keys: Key[], scale: string) {
  if (scale === '실제 수치') return null
  if (scale === '시작점 100') return normalize(rows, keys)
  return rows.map((r) => ({
    ...r,
    values: Object.fromEntries(keys.map((k) => [k, changeAt(r, k)])),
  }))
}

export function indicatorIndex(rows: Point[], time: number | null | undefined) {
  if (time == null) return rows.length - 1
  if (!rows.length || time > rows.at(-1)!.time) return -1
  return rows.findLastIndex((row) => row.time <= time)
}

export function profitMilestones(rows: Point[]) {
  const notes = new Map<number, string>()
  let peak = -Infinity
  rows.forEach((r, j) => {
    const profit = r.report?.profit,
      prev = rows[j - 1]?.report
    if (profit == null || r.report === prev) return
    if (prev?.profit != null && prev.consolidated === r.report?.consolidated) {
      if (prev.profit <= 0 && profit > 0) notes.set(j, '영업이익 흑자 전환')
      else if (prev.profit >= 0 && profit < 0) notes.set(j, '영업이익 적자 전환')
      else if (profit > peak) notes.set(j, '조회 기간 영업이익 최고치 경신')
    }
    peak = Math.max(peak, profit)
  })
  return notes
}
