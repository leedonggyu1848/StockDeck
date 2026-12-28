import { csv } from '../ui/csv.ts'
import type { DirectionChanges } from './directionChanges.ts'
import { rateSource } from './export.ts'
import { day } from './format.ts'
import { listedChange } from './rankings.ts'

export function directionCsv(data: DirectionChanges, past: boolean) {
  return csv({
    columns: [
      '종목코드',
      '시장 범위',
      '전일(KST)',
      '기준일(KST)',
      '전일 방향',
      '기준일 방향',
      ...['전일', '기준일'].flatMap((date) =>
        ['종목명', '시장', '등락률(%)', '등락률 구분', '거래대금(원)'].map((k) => date + ' ' + k),
      ),
      '출처',
    ],
    rows: data.rows.map(({ before, after, from, to }) => [
      after.code,
      data.market,
      day(data.base).replaceAll('.', '-'),
      day(data.time).replaceAll('.', '-'),
      from,
      to,
      ...[before, after].flatMap((s, i) => [
        s.name,
        s.market,
        listedChange(s),
        rateSource(s, i === 0 || past),
        s.quote!.amount,
      ]),
      '금융위원회 주식시세정보 · KRX 원주가',
    ]),
  })
}
