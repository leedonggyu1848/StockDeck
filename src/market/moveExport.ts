import { csv } from '../ui/csv.ts'
import type { MoveTable } from './dailyMoves.ts'
import { day } from './format.ts'

const iso = (time: number) => day(time).replaceAll('.', '-')

export function moveCsv(table: MoveTable, start: number, order: string) {
  const { rows, columns, market, latest } = table
  return csv({
    columns: [
      '목록 기준일(KST)',
      '목록 순서',
      '정렬',
      '종목코드',
      '기준일 종목명',
      '기준일 소속 시장',
      '거래일(KST)',
      '당일 소속 시장',
      '종목 등락률(%)',
      '등락률 미표시 사유',
      '비교 시장',
      '시장 종목 수',
      '시장 중앙값(%)',
      '종목과 시장의 차이(%p)',
      '표의 종목 수',
      '표에서 등락률이 있는 종목 수',
      '표 중앙값(%)',
      '표와 시장의 차이(%p)',
      '표 내 상승',
      '표 내 보합',
      '표 내 하락',
      '등락률 계산',
      '표본 범위',
      '원래 묶음 종목 수',
      '출처',
    ],
    rows: rows.flatMap(({ stock, cells, position }) =>
      columns.map((d, i) => {
        const item = cells[i]!
        return [
          iso(latest),
          start + position + 1,
          order,
          stock.code,
          stock.name,
          stock.market,
          iso(d.time),
          item.market,
          item.rate / 100,
          item.reason || null,
          market,
          d.market.count,
          d.market.value / 100,
          item.gap / 100,
          rows.length,
          d.group.count,
          d.rate / 100,
          d.gap / 100,
          d.group.up,
          d.group.flat,
          d.group.down,
          d.published ? '공표값' : '종가와 전일 대비 금액으로 계산',
          table.fixed ? '모든 날 등락률이 있는 종목' : '날짜별 유효 종목',
          table.size,
          '공공데이터포털 금융위원회 주식시세정보 · KRX',
        ]
      }),
    ),
  })
}
