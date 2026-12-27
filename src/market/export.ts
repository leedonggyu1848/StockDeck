import { csv } from '../ui/csv.ts'
import type { Listing } from './catalog.ts'
import { activityMetrics, comparisons } from './activity.ts'
import { periods, type MarketContext } from './context.ts'
import { day } from './format.ts'
import {
  numericUnit,
  rangeText,
  readValue,
  rangePrecision,
  inRange,
  type NumericRange,
} from './numericFilters.ts'
import { listedChange } from './rankings.ts'

const iso = (time: number | undefined) => (time == null ? null : day(time).replaceAll('.', '-'))

export function rateSource(stock: Listing, past: boolean) {
  if (!Number.isFinite(listedChange(stock))) return '미제공'
  return past ? '전일 대비 금액으로 계산' : '공표값'
}

// 표의 접힌 행까지 같은 정렬 순서로 저장한다. 요약 단위(억·조)로 반올림하기 전 값이다.
export function marketCsv(
  rows: readonly Listing[],
  past: boolean,
  context?: MarketContext,
  ranges: readonly NumericRange[] = [],
) {
  const time = context?.days[0] ?? rows[0]?.quote?.time
  const columns = [
    '기준일(KST)',
    '시장',
    '종목코드',
    '종목명',
    '종가(원)',
    '등락 기준가(원)',
    '전일 대비(원)',
    '등락률(%)',
    '등락률 구분',
    '거래대금(원)',
    '거래량(주)',
    '시가총액(원)',
    '상장주식 수(주)',
    '출처',
  ]
  if (context)
    columns.push(
      ...periods.map((n) => n + '거래일 전 기준일'),
      ...comparisons.map((key) =>
        key.endsWith('배수')
          ? '직전 20거래일 평균 대비 ' + key
          : key.replace('일 등락률', '거래일 누적 등락률(%)'),
      ),
      '최근 60거래일 중 마지막 기준가 변경일',
      '변경 전일 종가(원)',
      '변경일 등락 기준가(원)',
      '기간 비교 중단일(미확인 평일)',
    )
  const summary = ranges.map(rangeText).join(' · ')
  if (ranges.length)
    columns.push(
      '적용한 수치 조건',
      ...ranges.map((r) => '조건값 ' + r.field + '(' + numericUnit(r.field) + ')'),
    )
  return csv({
    columns,
    rows: rows.map((stock) => {
      const q = stock.quote
      if (!q || q.time !== time) throw Error('종목 시세의 기준일이 다릅니다.')
      const fields = [
        iso(q.time),
        stock.market,
        stock.code,
        stock.name,
        stock.price,
        stock.previous,
        stock.price - stock.previous,
        listedChange(stock),
        rateSource(stock, past),
        q.amount,
        q.volume,
        Math.round(stock.capitalization * 1e8),
        q.shares,
        '금융위원회 주식시세정보 · KRX 원주가',
      ]
      if (context) {
        const activity = context.activity[stock.code]
        const changed = activity?.rebase
        const values = activityMetrics(stock, activity)
        fields.push(
          ...periods.map((n) => iso(context.days[n])),
          ...comparisons.map((k) => values[k]),
          iso(changed?.time),
          changed?.previous ?? null,
          changed?.base ?? null,
          iso(context.missingWeekday),
        )
      }
      if (ranges.length) {
        const metrics = ranges.map((r) => {
          const value = readValue(stock, r.field, context)
          if (!inRange(value, r)) throw Error('종목의 수치 조건과 표시된 값이 다릅니다.')
          return rangePrecision(value)
        })
        fields.push(summary, ...metrics)
      }
      return fields
    }),
  })
}
