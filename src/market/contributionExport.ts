import { csv } from '../ui/csv.ts'
import type { Listing } from './catalog.ts'
import { contributionFields, type Contributions, type Contributor } from './contributions.ts'
import { day } from './format.ts'
import type { WeightSeries } from './weightHistory.ts'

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

export function averageCsv(data: WeightSeries) {
  const iso = (ms: number) => day(ms).replaceAll('.', '-')
  return csv({
    columns: [
      '기준일(KST)',
      '시총 기준일(KST)',
      '시장 범위',
      '대상 종목 수',
      '상승',
      '보합',
      '하락',
      '시총 가중 평균(%)',
      '단순 평균(%)',
      '하루 차이(%p)',
      '당일 방향 반대',
      '누적 시작일(KST)',
      '시총 가중 누적(%)',
      '단순 평균 누적(%)',
      '누적 차이(%p)',
      '출처',
    ],
    rows: data.rows.map((r) => [
      iso(r.time),
      iso(r.base),
      data.market,
      r.count,
      r.up,
      r.count - r.up - r.down,
      r.down,
      r.weighted,
      r.equal,
      r.gap,
      r.opposite ? '예' : '아니요',
      iso(data.base),
      r.totalWeighted,
      r.totalEqual,
      r.totalGap,
      '금융위원회 주식시세정보 · KRX 원주가 · StockDeck 자체 계산',
    ]),
  })
}
