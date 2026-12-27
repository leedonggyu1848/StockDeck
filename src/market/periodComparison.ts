import { drawdownPath } from './drawdown.ts'
import { day } from './format.ts'
import { dayMs, referenceChanges, type Bar } from './series.ts'
import { tradingDates, type Session } from './sessions.ts'
import type { Quote } from './catalog.ts'
import type { Bounds } from './api.ts'

export const horizons = [5, 20, 60, 120, 250] as const
export const periodViews = ['누적 등락률', '종목 간 차이', '고점 대비'] as const
export type PeriodView = (typeof periodViews)[number]

// N거래일 전 종가부터 기준일 종가까지 N+1개의 같은 거래일을 사용한다.
// 저장 기록 자체가 없는 평일을 휴장일로 간주하거나 기준일 이후 시세로 메우지 않는다.
export function periodDates(records: readonly Session[], bounds: Bounds, count: number) {
  const times = tradingDates(records, bounds).slice(-count - 1)
  const missing = (issue: string) => ({ times: [] as number[], issue })
  if (times.at(-1) !== bounds.latest) return missing('기준일의 시장 자료가 없어요.')
  if (times.length < count + 1)
    return missing(
      '기준일보다 앞선 거래일이 ' +
        (times.length - 1) +
        '일 있어요. 기간을 줄이거나 더 최근 날짜를 선택하세요.',
    )
  const dates = new Set(records.map((r) => r.time))
  if (new Set(times).size !== times.length)
    return missing('거래일이 중복돼요. 시장 자료를 확인하세요.')
  for (let t = times[0]!; t < bounds.latest; t += dayMs) {
    const weekday = new Date(t).getUTCDay()
    if (weekday !== 6 && weekday !== 0 && !dates.has(t))
      return missing(day(t) + ' 시장 자료를 확인하지 못해 기간을 비교할 수 없어요.')
  }
  return { times, issue: '' }
}

const clean = (v: number) => (Math.abs(v) < 1e-10 ? 0 : v)

// 기준가 변경 시점에만 배율을 갱신한다. 매일 반올림한 등락률을 곱하지 않으며
// 종가가 같은 고점으로 돌아왔을 때는 미세한 누적 오차 때문에 회복을 놓치지 않는다.
export function periodLine(
  times: readonly number[],
  daily: readonly Bar[],
  quote: Pick<Quote, 'time' | 'price'>,
) {
  const fail = (issue: string) => ({ issue, line: null })
  const from = times[0],
    through = times.at(-1)
  if (from == null || through == null || through !== quote.time || times.length < 2)
    return fail('시세 기준일 불일치')
  const byTime = new Map<number, Bar>()
  for (const bar of daily) {
    if (bar.time < from || bar.time > through) continue
    if (byTime.has(bar.time)) return fail(day(bar.time) + ' 일봉 중복')
    byTime.set(bar.time, bar)
  }
  if (!byTime.has(from)) {
    const observed = daily.filter((b) => b.time <= through && b.volume > 0 && b.close > 0)
    if (!observed.length) return fail('기준일까지 거래 일봉 없음')
    const first = Math.min(...observed.map((r) => r.time))
    if (first > from)
      return fail('저장된 첫 거래 일봉 ' + day(first) + ' · 기준일까지 ' + observed.length + '개')
  }
  const bars: Bar[] = []
  const prices: number[] = []
  let correction = 1
  for (const time of times) {
    const bar = byTime.get(time)
    if (!bar || !(bar.volume > 0) || !(bar.close > 0) || !Number.isFinite(bar.close))
      return fail(day(time) + ' 거래 일봉 없음')
    const previous = bars.at(-1)
    if (previous) {
      const base = bar.reference
      if (!base || base <= 0 || !Number.isFinite(base)) return fail(day(time) + ' 등락 기준가 없음')
      if (previous.close !== base) correction *= previous.close / base
    }
    const value = correction * bar.close
    if (!Number.isFinite(value) || value <= 0) return fail(day(time) + ' 누적 등락 계산 불가')
    bars.push(bar)
    prices.push(value)
  }
  if (byTime.size !== bars.length) return fail('시장 거래일과 일봉 날짜 불일치')
  if (bars.at(-1)?.close !== quote.price) return fail('기준일 종가 불일치')
  const start = prices[0]!
  const changes = prices.map((v) => clean((100 * (v - start)) / start))
  const drawdown = drawdownPath(prices.length, (i) => prices[i]!)
  const rebased = referenceChanges(bars, from, through)
  return { issue: '', line: { bars, changes, drawdown, rebased } }
}
export type PeriodLine = NonNullable<ReturnType<typeof periodLine>['line']>

export function periodValues(line: PeriodLine, view: PeriodView, base: PeriodLine) {
  if (view === '고점 대비') return line.drawdown.values
  if (view === '종목 간 차이') return line.changes.map((v, i) => clean(v - base.changes[i]!))
  return line.changes
}

export function widestGap(lines: readonly PeriodLine[]) {
  if (lines.length < 2) return null
  let widest: { index: number; gap: number; high: number; low: number } | null = null
  for (let i = 1; i < lines[0]!.changes.length; i++) {
    const rates = lines.map((r) => r.changes[i]!)
    const max = Math.max(...rates),
      min = Math.min(...rates)
    const gap = clean(max - min)
    if (gap > (widest?.gap ?? 0))
      widest = { index: i, gap, high: rates.indexOf(max), low: rates.indexOf(min) }
  }
  return widest
}

// 선택한 종목을 전부 유지할 수 있을 때만 짧은 기간을 제안한다.
export function shorterPeriod(
  records: readonly Session[],
  bounds: Bounds,
  count: number,
  series: readonly { daily: readonly Bar[]; quote: Pick<Quote, 'time' | 'price'> }[],
) {
  if (!series.length) return
  return horizons.findLast((n) => {
    if (n >= count) return false
    const { times, issue } = periodDates(records, bounds, n)
    return !issue && series.every(({ daily, quote }) => periodLine(times, daily, quote).line)
  })
}
