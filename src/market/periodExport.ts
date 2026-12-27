import { csv } from '../ui/csv.ts'
import type { Listing } from './catalog.ts'
import { day } from './format.ts'
import { periodValues, type PeriodLine } from './periodComparison.ts'

type Entry = { stock: Pick<Listing, 'code' | 'name' | 'market'>; line: PeriodLine }
const iso = (time: number) => day(time).replaceAll('.', '-')

// 한 행은 한 거래일의 한 종목이다. 일자별 최대 낙폭은 그날까지 관측한 값만 쓴다.
export function periodCsv(rows: readonly Entry[], code: string) {
  const base = rows.find((r) => r.stock.code === code)
  const times = base?.line.bars.map((b) => b.time)
  if (
    !base ||
    !times?.length ||
    rows.some(
      ({ line }) =>
        line.bars.length !== times.length || line.bars.some((bar, i) => bar.time !== times[i]),
    )
  )
    throw Error('종목별 거래일이 달라요.')
  const entries = rows.map(({ stock, line }) => ({
    stock,
    line,
    gaps: periodValues(line, '종목 간 차이', base.line),
    worst: 0,
  }))
  return csv({
    columns: [
      '거래일(KST)',
      '시작 후 거래일 수',
      '종목코드',
      '종목명',
      '시장',
      '기준 종목코드',
      '기준 종목명',
      '종가(원)',
      '등락 기준가(원)',
      '기준가 변경',
      '거래량(주)',
      '거래대금(원)',
      '누적 등락률(%)',
      '기준 종목과 차이(%p)',
      '고점 대비(%)',
      '해당일까지 최대 낙폭(%)',
      '출처',
      '계산 기준',
    ],
    rows: times.flatMap((time, i) =>
      entries.map((entry) => {
        const { stock, line, gaps } = entry
        const bar = line.bars[i]!
        const depth = line.drawdown.values[i]!
        entry.worst = Math.min(entry.worst, depth)
        return [
          iso(time),
          i,
          stock.code,
          stock.name,
          stock.market,
          base.stock.code,
          base.stock.name,
          bar.close,
          bar.reference,
          i === 0 ? null : bar.reference !== line.bars[i - 1]!.close ? '변경' : '동일',
          bar.volume,
          bar.amount,
          line.changes[i],
          gaps[i],
          depth,
          entry.worst,
          '금융위원회 주식시세정보 · KRX 원주가',
          '시작일 종가부터 일별 등락 누적 · 배당금 제외',
        ]
      }),
    ),
  })
}
