import type { Listing } from '../../market/catalog.ts'
import type { rangeChange } from '../../market/dailyChange.ts'
import { drawdownPath } from '../../market/drawdown.ts'
import { day } from '../../market/format.ts'
import { csv } from '../../ui/csv.ts'

export type BasisPath = NonNullable<ReturnType<typeof rangeChange>['path']>
export const basisViews = ['누적 등락률', '하루 등락률', '고점 대비'] as const
export type BasisView = (typeof basisViews)[number]

const rate = (begin: number, end: number) => {
  const n = (100 * (end - begin)) / begin
  return Math.abs(n) < 1e-10 ? 0 : n
}

// 두 경로 모두 첫 시가를 시작점과 최초 고점으로 삼고 이후 매일 종가를 관측한다.
// 주·월 차트에서도 기준가가 바뀐 당일의 움직임과 전일 종가를 비교할 수 있다.
export function basisPoints({ bars, prices }: BasisPath) {
  const start = bars[0]!.open
  const rawDraw = drawdownPath(bars.length + 1, (i) => (i ? bars[i - 1]!.close : start))
  const linkedDraw = drawdownPath(bars.length + 1, (i) => (i ? prices[i - 1]! : start))
  return bars.map(({ time, open, close, reference }, i) => {
    const previous = bars[i - 1]?.close
    const rawStart = previous ?? start
    const linkedStart = i === 0 ? start : reference!
    return {
      time,
      open,
      close,
      reference,
      previous,
      changed: rawStart !== linkedStart,
      '누적 등락률': [rate(start, close), rate(start, prices[i]!)] as const,
      '하루 등락률': [rate(rawStart, close), rate(linkedStart, close)] as const,
      '고점 대비': [rawDraw.values[i + 1]!, linkedDraw.values[i + 1]!] as const,
    }
  })
}
export type BasisPoint = ReturnType<typeof basisPoints>[number]

export function basisCsv(stock: Pick<Listing, 'code' | 'name'>, points: readonly BasisPoint[]) {
  if (!points.length) throw Error('비교할 일봉이 없습니다.')
  const first = points[0]!
  return csv({
    columns: [
      '종목코드',
      '종목명',
      '거래일(KST)',
      '시가(원)',
      '종가(원)',
      '구간 내 직전 종가(원)',
      '당일 등락 기준가(원)',
      '직전 종가와 기준가 다름',
      '구간 첫 시가(원)',
      '하루 등락 시작 가격',
      ...basisViews.flatMap((label) => [
        '원주가 ' + label + '(%)',
        '기준가 연결 ' + label + '(%)',
        label + ' 차이(연결-원주가 %p)',
      ]),
      '출처',
    ],
    rows: points.map((r, i) => [
      stock.code,
      stock.name,
      day(r.time).replaceAll('.', '-'),
      r.open,
      r.close,
      r.previous,
      r.reference,
      i === 0 ? null : r.changed ? '예' : '아니요',
      first.open,
      i === 0 ? '첫 시가' : '직전 종가 / 당일 등락 기준가',
      ...basisViews.flatMap((label) => {
        const [raw, linked] = r[label]
        return [raw, linked, linked - raw]
      }),
      '공공데이터포털 금융위원회 주식시세정보 · KRX 일봉 · 현금배당 미포함',
    ]),
  })
}
