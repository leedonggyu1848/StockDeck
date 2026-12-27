import { test } from 'node:test'
import assert from 'node:assert/strict'
import { comparisonCsv } from '../src/market/comparisonExport.ts'
import { priceMeasures } from '../src/market/comparison.ts'
import { annualComparison } from '../src/company/annualComparison.ts'

const time = Date.UTC(2026, 3, 8)
const stocks = ['001111', '00333K'].map((code, i) => ({
  code,
  name: i ? '=두번째' : '첫번째',
  market: 'KOSPI',
  price: 120,
  capitalization: 2.81,
  quote: { time, rate: i ? -1 : 2, volume: 10, amount: 1200, shares: 100 },
}))
const report = {
  time: time - 86400000,
  year: 2025,
  receipt: '20260407000999',
  consolidated: true,
  sales: 100,
  profit: -3,
  eps: 0,
}
test('시세 비교 CSV에는 담은 순서, 기준 종목과 %p를 포함하고 결측을 빈 칸으로 둔다', () => {
  const context = { days: [time], activity: { '001111': { changes: {}, rebase: { time } } } }
  const rows = priceMeasures(stocks, context, true)
  const data = comparisonCsv(stocks, rows, { kind: '시세', past: true, context })
  assert.ok(data.startsWith('\uFEFF"비교 항목","단위","첫번째 (001111)","\'=두번째 (00333K)"'))
  assert.match(data, /"차이 기준","","첫번째 \(001111\)"/)
  assert.match(data, /"당일 차이","%p",0,-3,/)
  assert.match(data, /"20일 차이","%p",,,/)
  assert.match(data, /"시가총액","원",281000000,281000000,/)
  assert.match(data, /기준가 변경일","","2026-04-08",,/)
  assert.doesNotMatch(data, /NaN|Infinity|undefined/)
  const gap = comparisonCsv(stocks, rows, {
    kind: '시세',
    past: true,
    context: { ...context, missingWeekday: time - 86400000 },
  })
  assert.match(gap, /미확인 평일.*2026-04-07/)
  assert.doesNotMatch(gap, /조회 완료/)
  assert.throws(() =>
    comparisonCsv(stocks, rows, {
      kind: '시세',
      past: false,
      context: { ...context, days: [time + 1] },
    }),
  )
})
test('실적 비교는 원본 공시 링크와 재무제표 범위를 담고 조회 실패와 캐시를 구별한다', () => {
  const reports = [report, undefined]
  const entries = [
    { report, data: { warning: '제한', updated: time / 1000 } },
    { error: '비공개 오류 정보' },
  ]
  const source = { kind: '연간 실적', year: 2025, entries }
  const data = comparisonCsv(stocks, annualComparison(reports).rows, source)
  assert.match(data, /"영업이익","원",-300000000,,/)
  assert.match(data, /"EPS","원\/주",0,,/)
  assert.match(data, /rcpNo=20260407000999/)
  assert.match(data, /"저장 자료 · 2026-04-08","조회 오류"/)
  assert.doesNotMatch(data, /비공개 오류 정보|제한/)
  const second = { ...report, consolidated: false }
  const mixed = comparisonCsv(stocks, annualComparison([report, second], true).rows, {
    ...source,
    entries: [{ report }, { report: second }],
  })
  assert.match(mixed, /"영업이익","원\/매출 100원",-3,-3,/)
  assert.match(mixed, /"연결","별도","연결과 별도 재무제표 혼재"/)
  assert.throws(() => comparisonCsv(stocks, [], { ...source, year: 2023 }))
  assert.throws(() =>
    comparisonCsv(stocks, [], {
      ...source,
      entries: [{ report: { ...report, time: time + 1 } }, {}],
    }),
  )
})
