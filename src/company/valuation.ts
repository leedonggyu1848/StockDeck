import type { Annual } from '../market/api.ts'
import { number, won } from '../market/format.ts'

export type ValuationMetric = {
  label: string
  name: string
  value: string
  description: string
  formula: string
  inputs: [string, string][]
  reason?: string
}

const available = (n: number | null | undefined): n is number => n != null && Number.isFinite(n)
const money = (n: number | null) =>
  available(n) ? n.toLocaleString('ko-KR', { maximumFractionDigits: 2 }) + '원' : '—'
const ratio = (n: number | null) => (available(n) ? n.toFixed(2) + '%' : '—')
const missingPrice = '유효한 종가가 없어 계산할 수 없어요.'
const missingDividend = '보통주 현금배당금 자료가 없어요. 배당금이 0원인지도 확인할 수 없어요.'
const missingEps = '공시에서 기본주당이익을 확인할 수 없어요.'
const missingBps = '기말 자본이나 유통주식 수를 확인할 수 없어요.'

function multiple(price: number, base: number | null, label: 'PER' | 'PBR'): ValuationMetric {
  const per = label === 'PER'
  const unit = per ? 'EPS' : 'BPS'
  const metric: ValuationMetric = {
    label,
    name: per ? '주가수익비율' : '주가순자산비율',
    description: per
      ? '종가가 해당 연도 주당순이익의 몇 배인지 보여줘요.'
      : '종가가 결산 시점 주당순자산의 몇 배인지 보여줘요.',
    formula: '종가 ÷ ' + unit,
    inputs: [
      ['종가', available(price) && price > 0 ? won(price) : '—'],
      [unit, money(base)],
    ],
    value: '—',
  }
  if (!available(base)) return { ...metric, reason: per ? missingEps : missingBps }
  if (base <= 0) return { ...metric, reason: unit + '가 0원 이하여서 배수를 표시하지 않아요.' }
  if (!available(price) || price <= 0) return { ...metric, reason: missingPrice }
  return { ...metric, value: (price / base).toFixed(2) + '배' }
}

export function valuation(annual: Annual, price: number): ValuationMetric[] {
  const { eps, bps, dividend, margin, profit, sales, roe, equityBasis: basis } = annual
  const validPrice = available(price) && price > 0
  const average =
    basis && available(basis.current) && available(basis.previous)
      ? (basis.current + basis.previous) / 2
      : null
  const scope = basis?.parent ? '지배기업 소유주 지분' : '자본총계'
  return [
    multiple(price, eps, 'PER'),
    multiple(price, bps, 'PBR'),
    {
      label: 'EPS',
      name: '주당순이익',
      value: money(eps),
      description: '보통주 한 주에 해당하는 이익이에요. 음수이면 주당 손실을 뜻해요.',
      formula: '손익계산서에 공시된 기본주당이익',
      inputs: [],
      reason: available(eps) ? undefined : missingEps,
    },
    {
      label: 'BPS',
      name: '주당순자산',
      value: money(bps),
      description: '결산 시점의 자본을 유통주식 한 주당 금액으로 환산했어요.',
      formula: '기말 자본 ÷ 유통주식 수',
      inputs: basis
        ? [
            [scope, money(basis.current)],
            ['유통주식 수', available(basis.shares) ? number(basis.shares) + '주' : '—'],
          ]
        : [],
      reason: available(bps)
        ? undefined
        : basis?.shares === 0
          ? '유통주식 수가 0주여서 계산할 수 없어요.'
          : missingBps,
    },
    {
      label: 'ROE',
      name: '자기자본이익률',
      value: ratio(roe),
      description:
        '평균 자기자본 대비 연간 순이익의 비율이에요. 전기 말과 당기 말 자본을 평균해요.',
      formula: '순이익 ÷ 평균 자기자본 × 100',
      inputs: basis
        ? [
            [basis.parent ? '지배기업 소유주 순이익' : '당기순이익', money(basis.earnings)],
            ['전기 말 ' + scope, money(basis.previous)],
            ['당기 말 ' + scope, money(basis.current)],
            ['평균 자기자본', money(average)],
          ]
        : [],
      reason: available(roe)
        ? undefined
        : average != null && average <= 0
          ? '평균 자기자본이 0원 이하여서 계산할 수 없어요.'
          : '같은 기준의 순이익과 전기·당기 말 자본을 모두 확인할 수 없어요.',
    },
    {
      label: '영업이익률',
      name: '영업이익률',
      value: ratio(margin),
      description: '매출에서 영업이익이 차지하는 비율이에요. 음수이면 영업손실을 뜻해요.',
      formula: '영업이익 ÷ 매출액 × 100',
      inputs: [
        ['영업이익', available(profit) ? won(profit * 1e8) : '—'],
        ['매출액', available(sales) ? won(sales * 1e8) : '—'],
      ],
      reason: available(margin)
        ? undefined
        : available(sales) && sales <= 0
          ? '매출액이 0원 이하여서 계산할 수 없어요.'
          : '매출액이나 영업이익을 확인할 수 없어요.',
    },
    {
      label: '주당배당금',
      name: '주당 현금배당금',
      value: money(dividend),
      description: '해당 사업연도에 보통주 한 주에 배정된 현금배당금이에요.',
      formula: '배당에 관한 사항의 보통주 주당 현금배당금',
      inputs: [],
      reason: available(dividend) ? undefined : missingDividend,
    },
    {
      label: '배당수익률',
      name: '배당수익률',
      value: validPrice && available(dividend) ? ratio((dividend * 100) / price) : '—',
      description:
        '지난 결산의 보통주 현금배당금과 종가를 비교해요. 향후 배당금은 달라질 수 있어요.',
      formula: '주당배당금 ÷ 종가 × 100',
      inputs: [
        ['주당배당금', money(dividend)],
        ['종가', validPrice ? won(price) : '—'],
      ],
      reason: !available(dividend) ? missingDividend : validPrice ? undefined : missingPrice,
    },
  ]
}
