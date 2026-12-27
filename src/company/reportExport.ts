import { csv } from '../ui/csv.ts'
import { receiptUrl, type Annual, type Cached, type Quarter } from '../market/api.ts'
import type { Listing } from '../market/catalog.ts'
import { day } from '../market/format.ts'
import { trailingEarnings } from '../market/earnings.ts'
import { cashSummary, reportLabel, type Report } from './earningsComparison.ts'
import { measures, reportCell, reportLabels, type ReportCell } from './reportMatrix.ts'

export const periods = ['연간', '분기', '최근 4분기'] as const
type Period = (typeof periods)[number]
type Source = Cached<Annual[]> | Cached<Quarter[]>
const iso = (ms: number) => day(ms).replaceAll('.', '-')
const dateIndex = (r: Report) => r.year * 4 + (r.quarter ?? 0)

const extra = [
  '기본 EPS(원)',
  'BPS(원)',
  'ROE(%)',
  '보통주 주당 현금배당(원)',
  '영업현금흐름(억원)',
  '투자현금흐름(억원)',
  '재무현금흐름(억원)',
  '유형자산 취득(억원)',
  '잉여현금흐름(억원)',
  '자산(억원)',
  '부채(억원)',
  '자본(억원)',
  '부채비율(%)',
]
function annualValues(r: Annual) {
  const d = r.details ?? {}
  const { free, liabilityRatio } = cashSummary(d)
  return [
    r.eps,
    r.bps,
    r.roe,
    r.dividend,
    d.operating,
    d.investing,
    d.financing,
    d.capex,
    free,
    d.assets,
    d.liabilities,
    d.equity,
    liabilityRatio,
  ]
}

// 수치와 증감 해석은 따로 저장한다. 적자나 무이익에서 흑자로 바뀐 경우에는 증감률이 없다.
function changes({
  metric,
  change,
  previous,
  value,
  reason,
}: ReportCell): [number | null, string | null] {
  if (!change) return [null, reason]
  if (metric === 'margin') return [change.diff, null]
  const before = previous?.[metric]
  if (before == null || before <= 0 || (metric !== 'sales' && (value == null || value <= 0)))
    return [null, change.label]
  return [(100 * change.diff) / before, null]
}

function references(report: Report, source: readonly Report[], rolling: boolean) {
  const set = rolling
    ? source.filter(
        (q) => dateIndex(q) <= dateIndex(report) && dateIndex(q) > dateIndex(report) - 4,
      )
    : [report]
  const last = set.find((q) => q.quarter === 4)
  const third =
    last &&
    source.find(
      (q) => q.year === last.year && q.quarter === 3 && q.consolidated === last.consolidated,
    )
  return [
    reportLabel(set[0]!),
    reportLabel(report),
    ...set.map((r) => receiptUrl(r.receipt)),
    ...(report.quarter
      ? [third ? receiptUrl(third.receipt) : null, last ? '4분기는 연간 − 3분기 누적' : null]
      : []),
  ]
}

export function reportCsv(stock: Pick<Listing, 'code' | 'name'>, period: Period, source: Source) {
  const annual = period === '연간'
  const rolling = period === '최근 4분기'
  const data = [...source.data].sort((a, b) => dateIndex(a) - dateIndex(b))
  const quarters = data.filter((r): r is Quarter => 'quarter' in r)
  if (annual ? quarters.length > 0 : quarters.length !== data.length)
    throw Error('실적의 집계 기간을 확인하세요.')
  if (data.some((r, i) => i > 0 && dateIndex(r) === dateIndex(data[i - 1]!)))
    throw Error('중복된 사업 기간이 있어요.')
  const rows = rolling ? trailingEarnings(quarters) : data
  const columns = [
    '종목코드',
    '종목명',
    '집계',
    '사업연도',
    '마지막 분기',
    '회계 기준',
    '공개 기준일(KST)',
    '매출액(억원)',
    '영업이익(억원)',
    '순이익(억원)',
    '영업이익률(%)',
    ...measures.flatMap((k) => [
      reportLabels[k] + ' 전년 대비(' + (k === 'margin' ? '%p' : '%') + ')',
      reportLabels[k] + ' 비교 비고',
    ]),
    ...(annual ? extra : []),
    '시작 기간',
    '종료 기간',
    ...(rolling
      ? ['첫 분기 원문', '두 번째 분기 원문', '세 번째 분기 원문', '마지막 분기 원문']
      : ['보고서 원문']),
    ...(annual ? [] : ['4분기 계산용 3분기 원문', '4분기 산식']),
    '출처',
    '저장일(KST)',
    '조회 상태',
  ]
  return csv({
    columns,
    rows: rows.map((r) => [
      stock.code,
      stock.name,
      period,
      r.year,
      'quarter' in r ? r.quarter : null,
      r.consolidated ? '연결' : '별도',
      iso(r.time),
      ...measures.map((key) => r[key]),
      ...measures.flatMap((key) => changes(reportCell(rows, r, key))),
      ...('quarter' in r ? [] : annualValues(r)),
      ...references(r, data, rolling),
      annual && r.year < 2015 ? 'OpenDART 요약재무정보' : 'OpenDART',
      iso(source.updated * 1000),
      source.warning ? '갱신 실패 · 저장 자료' : '정상',
    ]),
  })
}
