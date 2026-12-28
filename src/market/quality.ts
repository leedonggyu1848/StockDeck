import { day, number } from './format.ts'

type Issue = {
  time: number
  recorded: number | null
  actual: number
  bars: number
  patterns: number
  missingMarket: boolean
  invalid: number
}

export type Quality = {
  checked: number
  first: number | null
  through: number | null
  latest: number | null
  days: number
  empty: number
  quotes: number
  bars: number
  idle: number
  noRange: number
  unchecked: number[]
  issues: Issue[]
  exclusions: { time: number; codes: string[] }[]
  rates: { traded: number; missing: number; different: number }
}

// 원 단위의 시가총액은 Number 정밀도를 넘을 수 있다.
export function portalValue(field: string, raw: string) {
  if (!/^-?\d+$/.test(raw)) return raw
  const shares = field === '거래량' || field === '상장주식 수'
  if (
    !shares &&
    !['시가', '고가', '저가', '종가', '전일 대비', '거래대금', '시가총액'].includes(field)
  )
    return raw
  return BigInt(raw).toLocaleString('ko-KR') + (shares ? '주' : '원')
}

export function issueText(row: Issue) {
  const details = []
  if (row.recorded !== row.actual)
    details.push(
      '기록 ' +
        (row.recorded == null ? '없음' : number(row.recorded) + '건') +
        ' / 원본 ' +
        number(row.actual) +
        '건',
    )
  if (row.bars !== row.patterns)
    details.push('일봉 ' + number(row.bars) + '건 / 패턴 ' + number(row.patterns) + '건')
  if (row.missingMarket) details.push('코스피 또는 코스닥 기록 없음')
  if (row.invalid) details.push('가격·수량·시장 값 이상 ' + number(row.invalid) + '건')
  return day(row.time) + ' · ' + details.join(' · ')
}

export function qualitySummary(report: Quality) {
  const { rates, issues, unchecked, quotes, bars, idle, noRange, latest } = report
  const matched = rates.traded - rates.missing - rates.different
  const mismatch = issues.length > 0 || quotes !== bars + idle + noRange
  const incomplete = !!(unchecked.length || rates.different || rates.missing)
  const ok = quotes > 0 && !mismatch && !incomplete
  const status = mismatch
    ? '일자별 저장 내역 확인 필요'
    : !quotes
      ? '저장된 시세 없음'
      : incomplete
        ? '추가 확인 필요'
        : '저장 건수와 최신 등락률 일치'
  const rows = [
    ['원본 시세', number(quotes) + '건'],
    ['미거래', number(idle) + '건'],
    ['시가·고가·저가 미제공', number(noRange) + '건'],
    ['차트용 일봉', number(bars) + '건'],
  ] as const
  const checks = [
    '저장 건수·시세 이상 ' + number(issues.length) + '일',
    '조회 기록이 없는 평일 ' + number(unchecked.length) + '일',
  ]
  if (latest != null) {
    checks.push(
      day(latest) +
        ' 거래 종목의 등락률 일치 ' +
        number(matched) +
        '/' +
        number(rates.traded) +
        '종목',
    )
    if (rates.missing) checks.push('공표 등락률 미제공 ' + number(rates.missing) + '종목')
    if (rates.different) checks.push('공표값과 계산값 차이 ' + number(rates.different) + '종목')
  }
  return { status, ok, rows, checks }
}
