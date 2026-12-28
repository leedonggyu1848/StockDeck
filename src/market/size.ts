import type { Listing } from './catalog.ts'
import { breadth } from './breadth.ts'

// 표시용 구간. 금액 자체는 억 원 단위로 저장된다.
export const capGroups = [
  '10조 이상',
  '1조 ~ 10조',
  '1천억 ~ 1조',
  '1천억 미만',
  '시총 미제공',
] as const
export type CapGroup = (typeof capGroups)[number]
export function capGroup(capitalization: number): CapGroup {
  if (!Number.isFinite(capitalization) || capitalization <= 0) return '시총 미제공'
  if (capitalization >= 100000) return '10조 이상'
  if (capitalization >= 10000) return '1조 ~ 10조'
  if (capitalization >= 1000) return '1천억 ~ 1조'
  return '1천억 미만'
}

export function sizeSummary(stocks: readonly Listing[]) {
  const active = stocks.filter((s) => !s.archived && s.quote?.volume !== 0)
  const total = active.reduce((sum, s) => sum + (s.quote?.amount ?? 0), 0)
  return capGroups
    .map((group) => {
      const members = active.filter((s) => capGroup(s.capitalization) === group)
      const summary = breadth(members, '전체')
      const amountShare = total > 0 ? (100 * summary.amount) / total : Number.NaN
      return { group, summary, amountShare, count: members.length }
    })
    .filter((r) => r.group !== '시총 미제공' || r.count > 0)
}
