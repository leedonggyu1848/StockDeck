import type { CashValues } from './cashWindows.ts'
import { reportValue } from './reportMatrix.ts'

const won = new Intl.NumberFormat('ko-KR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
export function cashValue(n: number | null, per100: boolean, short = false) {
  if (n === null) return '—'
  if (!per100) return reportValue('net', n, !short)
  if (n !== 0 && Math.abs(n) < 0.005) return n < 0 ? '−(0.01원 미만)' : '0.01원 미만'
  return won.format(n) + '원'
}

export function cashReading({ net, operating, free, capex }: CashValues, per100: boolean) {
  const value = (n: number) => (per100 ? '매출 100원당 ' : '') + cashValue(Math.abs(n), per100)
  if (operating === null) return ''
  if (operating < 0)
    return (
      (net !== null && net > 0 ? '순이익은 흑자지만 ' : '') +
      '영업활동에서 ' +
      value(operating) +
      '이 순유출됐어요.'
    )
  if (free !== null && capex !== null) {
    if (free < 0) return '유형자산 취득액이 영업현금흐름보다 ' + value(free) + ' 많아요.'
    if (!free) return '영업현금흐름과 유형자산 취득액이 같아요.'
    if (net !== null && net < 0)
      return '순손실을 기록했지만 유형자산 취득액을 뺀 영업현금은 ' + value(free) + '이에요.'
    return '영업현금흐름에서 유형자산 취득액을 빼면 ' + value(free) + '이 남아요.'
  }
  if (net === null) return ''
  const gap = operating - net
  return gap === 0
    ? '영업현금흐름과 순이익이 같아요.'
    : '영업현금흐름이 순이익보다 ' + value(gap) + (gap > 0 ? ' 많아요.' : ' 적어요.')
}
