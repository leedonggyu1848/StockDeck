import { csv } from '../ui/csv.ts'
import { day } from '../market/format.ts'
import { numericUnit } from '../market/numericFilters.ts'
import { positionScopes, type PositionSet } from './stockPosition.ts'
import type { PositionRow } from './positionDisplay.ts'

export function positionCsv(rows: PositionRow[], sets: (PositionSet | null)[]) {
  const stock = sets[0]!.selected
  return csv({
    columns: [
      '종목코드',
      '종목명',
      '기준일(KST)',
      '지표',
      '단위',
      '비교 기준',
      '비교 범위',
      '표본 단위',
      '기준일 값',
      '유효 표본',
      '자료 부족',
      '큰 순위',
      '더 큼',
      '같음(본인 포함)',
      '더 작음',
      '순위 위치(왼쪽 0~오른쪽 100)',
      '10% 경계',
      '25% 경계',
      '중앙값',
      '75% 경계',
      '90% 경계',
      '출처',
    ],
    rows: rows.flatMap((r) =>
      r.positions.map((p, j) => {
        const enough = p && p.count > 1
        const ranked = enough && p.rank ? p : null
        return [
          stock.code,
          stock.name,
          day(stock.time).replaceAll('.', '-'),
          r.field,
          numericUnit(r.field),
          positionScopes[j],
          sets[j]?.label ?? '비교 자료 없음',
          j === 2 ? '거래일' : '종목',
          r.value,
          p?.count,
          p?.missing,
          ranked?.rank,
          ranked?.higher,
          ranked?.ties,
          ranked?.lower,
          ranked?.midpoint,
          enough ? p.low : null,
          enough ? p.q1 : null,
          enough ? p.median : null,
          enough ? p.q3 : null,
          enough ? p.high : null,
          '금융위원회 주식시세정보 · KRX 원주가 · StockDeck 자체 계산',
        ]
      }),
    ),
  })
}
