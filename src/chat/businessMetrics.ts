import { rate } from '../chart/analysis/stats.ts'

type Period = {
  date: string
  year: number
  quarter?: number
  consolidated?: boolean
  sales: number | null
  profit: number | null
  net?: number | null
  margin: number | null
}

export function earningsComparison(rows: readonly Period[]) {
  const latest = rows[0]
  if (!latest) return null
  const base = rows.find(
    (r) =>
      r.year === latest.year - 1 &&
      r.quarter === latest.quarter &&
      r.consolidated === latest.consolidated,
  )
  if (!base) return null
  function change(now: number | null | undefined, before: number | null | undefined) {
    if (now == null || before == null) return null
    return { base: before, delta: now - before, growthPct: before > 0 ? rate(before, now) : null }
  }
  return {
    date: latest.date,
    baseDate: base.date,
    baseYear: base.year,
    quarter: base.quarter,
    sales: change(latest.sales, base.sales),
    profit: change(latest.profit, base.profit),
    net: change(latest.net, base.net),
    marginDeltaPp:
      latest.margin != null && base.margin != null ? latest.margin - base.margin : null,
  }
}

type Flow = {
  date: string
  foreign: number | null
  institute: number | null
  retail: number | null
}

export function flowTotals(rows: readonly Flow[]) {
  const latest = rows[0]
  if (!latest) return null
  function sum(key: 'foreign' | 'institute' | 'retail') {
    let total = 0
    for (const row of rows) {
      const value = row[key]
      if (value == null) return null
      total += value
    }
    return total
  }
  return {
    from: rows.at(-1)!.date,
    through: latest.date,
    count: rows.length,
    foreign: sum('foreign'),
    institute: sum('institute'),
    retail: sum('retail'),
  }
}
