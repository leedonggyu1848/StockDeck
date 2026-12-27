import type { ContributionField, Contributions } from './contributions.ts'

export function impactText(n: number, unit: '%' | '%p' | '' = '%p', digits = 4, sign = true) {
  if (!Number.isFinite(n)) return '—'
  if (Math.abs(n) < 1e-12) return (0).toFixed(digits) + unit
  const prefix = sign && n > 0 ? '+' : ''
  const small = n !== 0 && Math.abs(n) < 0.5 * 10 ** -digits
  if (small) {
    const lower = 10 ** -digits
    if (!sign && n > 0) return lower.toFixed(digits) + unit + ' 미만'
    return prefix + (n < 0 ? '−' : '') + '(' + lower.toFixed(digits) + unit + ' 미만)'
  }
  return prefix + n.toFixed(digits) + unit
}

export const weightText = (weight: number) => impactText(100 * weight, '%', 2, false)
export const averageText = (rate: number, field: ContributionField) =>
  impactText(rate, field === '차이' ? '%p' : '%', 2)

export function describeWeight(data: Contributions) {
  const weighted = data.totals['시총 가중']
  const mean = data.totals['단순 평균']
  const half = data.rows.length / 2
  if (weighted < 0 && data.up > half) return '절반 넘는 종목이 올랐지만 시총 가중 평균은 내렸어요.'
  if (weighted > 0 && data.down > half)
    return '절반 넘는 종목이 내렸지만 시총 가중 평균은 올랐어요.'
  if (weighted * mean < 0) return '시총 비중을 반영하면 평균 등락의 방향이 바뀌어요.'
  if (Math.abs(weighted - mean) < 0.005)
    return '시총 가중 평균과 단순 평균의 차이가 0.005%p 미만이에요.'
  return (
    '시총 가중 평균이 단순 평균보다 ' +
    Math.abs(weighted - mean).toFixed(2) +
    '%p ' +
    (weighted > mean ? '높아요.' : '낮아요.')
  )
}
