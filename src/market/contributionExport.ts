import { csv } from '../ui/csv.ts'
import type { Listing } from './catalog.ts'
import { contributionFields, type Contributions, type Contributor } from './contributions.ts'
import { day } from './format.ts'

export function contributionCsv(data: Contributions) {
  const { time, base, market, rows, excluded, totals } = data
  const current = day(time).replaceAll('.', '-')
  const prior = day(base).replaceAll('.', '-')
  const columns = [
    '기준일(KST)',
    '시총 기준일(KST)',
    '시장 범위',
    '종목코드',
    '종목명',
    '시장',
    '계산 제외 사유',
    '종가(원)',
    '당일 등락 기준가(원)',
    '거래량(주)',
    '등락률(%)',
    '전일 종목명',
    '계산 대상 내 전일 시총 순서',
    '전일 시가총액(원)',
    '시총 비중(%)',
    '동일 비중(%)',
    ...contributionFields.map((f) => f + ' 기여도(%p)'),
    '전체 대상 종목 수',
    '전체 시총 가중 평균(%)',
    '전체 단순 평균(%)',
    '전체 차이(%p)',
    '출처',
  ]
  function line(stock: Listing, reason: string, member?: Contributor) {
    const q = stock.quote
    if (q?.time !== time || (member && member.previous.quote?.time !== base))
      throw Error('시세 기준일이 다릅니다.')
    return [
      current,
      prior,
      market,
      stock.code,
      stock.name,
      stock.market,
      reason,
      q.price,
      q.previous,
      q.volume,
      member?.rate,
      member?.previous.name,
      member?.order,
      member ? Math.round(member.previous.capitalization * 1e8) : null,
      member ? member.weight * 100 : null,
      member ? 100 / rows.length : null,
      ...contributionFields.map((f) => member?.impact[f]),
      rows.length,
      totals['시총 가중'],
      totals['단순 평균'],
      totals['차이'],
      '금융위원회 주식시세정보 · KRX 원주가 · StockDeck 자체 계산',
    ]
  }
  return csv({
    columns,
    rows: [
      ...rows.map((r) => line(r.stock, '', r)),
      ...excluded.map((r) => line(r.stock, r.reason)),
    ],
  })
}
