import type { Quarter } from './api.ts'

// 발표 시점이 뒤바뀐 정정 보고서도 모두 공개된 이후에만 4개 분기 합산에 사용한다.
export function trailingEarnings(reports: readonly Quarter[]): Quarter[] {
  const results: Quarter[] = []
  for (let i = 3; i < reports.length; i++) {
    const current = reports[i]!
    const window = reports.slice(i - 3, i + 1)
    const period = (r: Quarter) => r.year * 4 + r.quarter
    if (
      !window.every(
        (r, j) => r.consolidated === current.consolidated && period(r) === period(current) - 3 + j,
      )
    )
      continue
    const sum = (key: 'sales' | 'profit' | 'net') => {
      let total = 0
      for (const row of window) {
        const value = row[key]
        if (value == null) return null
        total += value
      }
      return total
    }
    const sales = sum('sales'),
      profit = sum('profit')
    results.push({
      ...current,
      time: Math.max(...window.map((r) => r.time)),
      sales,
      profit,
      net: sum('net'),
      margin: sales != null && sales > 0 && profit != null ? (100 * profit) / sales : null,
    })
  }
  return results
}
