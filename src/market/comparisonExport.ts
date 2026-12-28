import { csv } from '../ui/csv.ts'
import { type Annual, receiptUrl } from './api.ts'
import type { Listing } from './catalog.ts'
import type { Measure } from './comparison.ts'
import type { MarketContext } from './context.ts'
import { rateSource } from './export.ts'
import { day } from './format.ts'
import { measureGuide } from './measureGuide.ts'

const units: Record<Measure['unit'], string> = {
  perHundred: '원/매출 100원',
  perShare: '원/주',
  price: '원',
  amount: '원',
  volume: '주',
  percent: '%',
  change: '%',
  difference: '%p',
  multiple: '배',
}
type Disclosure = {
  report?: Annual
  error?: string
  data?: { warning: string | null; updated: number }
}
type Source =
  | { kind: '시세'; past: boolean; context?: MarketContext }
  | { kind: '연간 실적'; year: number; entries: Disclosure[] }

type Value = string | number | null | undefined
const iso = (time: number) => day(time).replaceAll('.', '-')

// 열 순서와 표시 모드는 화면 그대로, 원·주 단위는 축약 전의 수치로 내보낸다.
// 원본 오류 문구나 미공개 보고서 주소가 파일에 남지 않게 상태만 분류한다.
export function comparisonCsv(stocks: Listing[], rows: Measure[], source: Source) {
  const first = stocks[0]
  const time = first?.quote?.time
  if (
    !first ||
    time == null ||
    stocks.some((s) => s.quote?.time !== time) ||
    rows.some((r) => r.values.length !== stocks.length)
  )
    throw Error('비교표의 종목과 기준일을 확인하세요.')
  const result: Value[][] = []
  function field(name: string, values: Value[] | Value, note = '') {
    result.push([name, '', ...(Array.isArray(values) ? values : stocks.map(() => values)), note])
  }
  field('기준일(KST)', iso(time))
  field(
    '시장',
    stocks.map((s) => s.market),
  )
  field(
    '종목코드',
    stocks.map((s) => s.code),
  )
  if (source.kind === '시세') {
    const { context, past } = source
    if (context && context.days[0] !== time) throw Error('기간 자료의 기준일이 다릅니다.')
    field('출처', '금융위원회 주식시세정보 · KRX 원주가')
    field(
      '당일 등락률 구분',
      stocks.map((s) => rateSource(s, past)),
    )
    if (rows.some((r) => r.unit === 'difference'))
      field('차이 기준', first.name + ' (' + first.code + ')')
    field(
      '기간 자료',
      context?.missingWeekday
        ? '확인된 ' + context.days.length + '거래일'
        : context
          ? '조회 완료'
          : '조회 불가',
    )
    if (context?.missingWeekday) field('기간 비교 중단일(미확인 평일)', iso(context.missingWeekday))
    if (context)
      field(
        '최근 60거래일 중 마지막 기준가 변경일',
        stocks.map((s) => {
          const change = context.activity[s.code]?.rebase
          return change ? iso(change.time) : null
        }),
      )
  } else {
    const { year, entries } = source
    if (
      entries.length !== stocks.length ||
      entries.some(({ report: r }) => r && (r.year !== year || r.time > time))
    )
      throw Error('사업연도 또는 보고서 접수일을 확인하세요.')
    const scopes = entries.map(({ report: r }) => (r ? (r.consolidated ? '연결' : '별도') : null))
    const mixed = scopes.includes('별도') && scopes.includes('연결')
    field('출처', 'OpenDART 사업보고서')
    field('사업연도', year)
    field(
      '자료 상태',
      entries.map(({ error, data, report }) =>
        error
          ? '조회 오류'
          : !report
            ? '기준일 자료 없음'
            : data?.warning
              ? '저장 자료 · ' + iso(data.updated * 1000)
              : '공시 확인',
      ),
    )
    field('재무제표', scopes, mixed ? '연결과 별도 재무제표 혼재' : '')
    field(
      '공시일',
      entries.map(({ report: r }) => (r ? iso(r.time) : null)),
    )
    field(
      '원문',
      entries.map(({ report: r }) => (r ? receiptUrl(r.receipt) : null)),
    )
  }
  for (const row of rows) {
    result.push([
      row.name,
      units[row.unit],
      ...row.values.map((v) => (row.unit === 'amount' ? Math.round(v) : v)),
      [row.note, measureGuide(row, first.name)].filter(Boolean).join(' · '),
    ])
  }
  return csv({
    columns: [
      '비교 항목',
      '단위',
      ...stocks.map((s) => s.name + ' (' + s.code + ')'),
      '계산 기준과 풀이',
    ],
    rows: result,
  })
}
