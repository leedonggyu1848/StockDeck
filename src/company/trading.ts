export const investors = [
  ['foreigner', '외국인'],
  ['institution', '기관'],
  ['individual', '개인'],
] as const

const decimals = new Intl.NumberFormat('ko-KR', { maximumFractionDigits: 2 })
export function amountInEok(value: number, net = true) {
  const sign = net && value > 0 ? '+' : ''
  if (value !== 0 && Math.abs(value) < 1_000_000) return (value < 0 ? '−' : sign) + '0.01 미만'
  return sign + decimals.format(value / 1e8)
}
