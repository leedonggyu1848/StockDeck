export type Month = { key: string; start: number; partial: boolean }

export function yearlyCalendar<T extends Month>(months: readonly T[]) {
  const byYear = new Map<string, (T | undefined)[]>()
  for (const item of months) {
    const year = item.key.slice(0, 4)
    const row = byYear.get(year) ?? Array<T | undefined>(12).fill(undefined)
    row[new Date(item.start).getUTCMonth()] = item
    byYear.set(year, row)
  }
  return [...byYear].reverse()
}
