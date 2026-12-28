import { dayListings, type Quote } from './catalog.ts'
import { api, type Bounds } from './api.ts'
import { day } from './format.ts'
import { resource } from './resource.ts'
import { dayMs } from './series.ts'

export type Session = { time: number; count: number; checked: number }
export const loadSessions = () => api<Session[]>('market/sessions')
export const storedSessions = resource(loadSessions)

export function recentSessions(records: readonly Session[], today: number) {
  const byDate = new Map(records.map((row) => [row.time, row]))
  const result = []
  for (let t = today - dayMs; result.length < 5; t -= dayMs) {
    const weekday = new Date(t).getUTCDay()
    if (weekday !== 0 && weekday !== 6) result.push({ time: t, session: byDate.get(t) })
  }
  return result.reverse()
}

export function coverage(records: readonly Session[]) {
  const years = new Map<string, { active: number; empty: number; rows: number }>()
  for (const row of records) {
    const year = day(row.time).slice(0, 4)
    const value = years.get(year) ?? { active: 0, empty: 0, rows: 0 }
    if (row.count > 0) value.active++
    else value.empty++
    value.rows += row.count
    years.set(year, value)
  }
  return [...years]
}

export function tradingDates(records: readonly Session[], { oldest, latest }: Bounds) {
  return records
    .filter((r) => r.count > 0 && r.time <= latest && r.time >= oldest)
    .map((r) => r.time)
    .sort((a, b) => a - b)
}

export async function loadDay(time: number) {
  const quotes = await api<Quote[]>('market/day/' + time)
  if (!quotes.length || quotes.some((q) => q.time !== time)) {
    throw Error('요청한 기준일의 시세를 확인할 수 없어요.')
  }
  return dayListings(quotes)
}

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
