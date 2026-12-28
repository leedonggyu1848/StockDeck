import { receiptUrl } from '../market/api.ts'
import type { Listing } from '../market/catalog.ts'
import { day } from '../market/format.ts'
import { csv } from '../ui/csv.ts'
import { comparePeriods, missingTotal, type FiscalProgress } from './fiscalProgress.ts'
import { measures, reportLabels } from './reportMatrix.ts'

const stamp = (time: number | null) => (time == null ? null : day(time).replaceAll('.', '-'))
const scope = (group: boolean) => (group ? '연결' : '별도')

// 각 사업연도에서 선택 분기 이후의 실적은 넣지 않는다.
// 이전 연도의 금액과 누적값도 파일 자체에서 다시 계산할 수 있도록 분기별로 한 줄씩 기록한다.
export function fiscalCsv(
  stock: Pick<Listing, 'name' | 'code'>,
  progress: FiscalProgress,
  updated: number,
) {
  const { annual, end, consolidated } = progress
  return csv({
    columns: [
      '종목코드',
      '종목명',
      '비교 기준',
      '사업연도',
      '분기',
      '항목',
      '금액·비율 단위',
      '해당 분기',
      '전년 동기 대비 분기 차이',
      '1분기부터 누적',
      '전년 동기 대비 누적 차이',
      '차이 단위',
      '개별 분기 제한',
      '누적 제한',
      '분기 비교 제한',
      '누적 비교 제한',
      '보고서 기준',
      '개별 분기 공개 기준일(KST)',
      '누적 공개 기준일(KST)',
      '보고서 원문',
      '4분기 차감에 쓴 3분기 원문',
      '출처',
      '자료 조회일(KST)',
    ],
    rows: annual.flatMap(({ year, periods }, j) =>
      periods.flatMap(({ q, report, single, cumulative }, i) => {
        const prior = annual[j - 1]?.periods[i]
        const third = q === 4 ? periods[2]?.report : null
        if (q > end || q !== i + 1 || (report && report.year !== year))
          throw Error('분기 범위가 달라요.')
        return measures.map((m) => {
          const margin = m === 'margin'
          const difference = prior ? comparePeriods(single, prior.single, m) : null
          const running = prior ? comparePeriods(cumulative, prior.cumulative, m) : null
          return [
            stock.code,
            stock.name,
            scope(consolidated),
            year,
            q,
            reportLabels[m],
            margin ? '%' : '억원',
            single.fields[m],
            difference?.difference,
            cumulative.fields[m],
            running?.difference,
            margin ? '%p' : '억원',
            missingTotal(single, m) || null,
            missingTotal(cumulative, m) || null,
            difference ? difference.issue || difference.priorIssue || null : '비교 범위 밖',
            running ? running.issue || running.priorIssue || null : '비교 범위 밖',
            report ? scope(report.consolidated) : null,
            stamp(report?.time ?? null),
            stamp(cumulative.time),
            report ? receiptUrl(report.receipt) : null,
            third && report && third.consolidated === report.consolidated
              ? receiptUrl(third.receipt)
              : null,
            'OpenDART 개별 분기 합산',
            stamp(updated * 1000),
          ]
        })
      }),
    ),
  })
}
