import { receiptUrl } from '../market/api.ts'
import { day } from '../market/format.ts'
import { csv } from '../ui/csv.ts'
import { eventPeriods, type AfterBasis, type FilingEvent } from './filingPrices.ts'

const date = (time: number) => day(time).replaceAll('.', '-')

// 같은 날 제출한 공시 수가 수익률 분포에 영향을 주지 않도록 접수일별로 한 행만 쓴다.
// 개별 공시는 종목코드와 접수일을 키로 공시 목록 CSV에서 찾을 수 있다.
export function filingPricesCsv(
  code: string,
  filters: string,
  events: readonly FilingEvent[],
  basis: AfterBasis,
  latest: number,
) {
  return csv({
    columns: [
      '종목코드',
      '접수일(KST)',
      '공시 수',
      '첫 공시명',
      '첫 공시 원문',
      '첫 거래일',
      '1·5·20일 뒤 비교 기준',
      ...eventPeriods.map((period) => period + ' 등락률(%)'),
      ...eventPeriods.flatMap((period) =>
        [
          '시작일',
          '시작 종가(원)',
          '종료일',
          '종료 종가(원)',
          '기준가 변경(날짜 직전종가→기준가)',
          '미산출 사유',
        ].map((field) => period + ' ' + field),
      ),
      '조회 조건',
      '시세 최종일',
      '산식',
      '출처',
    ],
    rows: events.map((event) => [
      code,
      date(event.time),
      event.filings.length,
      event.filings[0]!.title,
      receiptUrl(event.filings[0]!.receipt),
      event.first ? date(event.first.time) : null,
      basis,
      ...event.metrics.map((m) => (m.rate === null ? null : Number(m.rate.toFixed(8)))),
      ...event.metrics.flatMap(({ from, through, rebased, issue }) => [
        from ? date(from.time) : null,
        from?.close,
        through ? date(through.time) : null,
        through?.close,
        rebased.map((c) => date(c.time) + ' ' + c.previous + '→' + c.base).join(' / ') || null,
        issue || null,
      ]),
      filters,
      date(latest),
      '거래일별 종가/기준가 누적 · 배당 제외',
      'OpenDART · 금융위원회 KRX',
    ]),
  })
}
