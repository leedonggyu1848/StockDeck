import { test } from 'node:test'
import assert from 'node:assert/strict'
import { previousReport, earningsChange, cashSummary } from '../src/company/earningsComparison.ts'

test('실적 변화는 직전 분기의 연도 경계와 전년 동기를 각각 찾고 빠진 기간을 대체하지 않는다', () => {
  const q = { year: 2025, quarter: 1 }
  const reports = [{ year: 2024, quarter: 1 }, { year: 2024, quarter: 4 }, q]
  assert.equal(previousReport(reports, q, '직전 분기'), reports[1])
  assert.equal(previousReport(reports, q, '전년 동기'), reports[0])
  assert.equal(previousReport(reports, { year: 2025, quarter: 2 }, '전년 동기'), undefined)
  assert.equal(
    previousReport([{ year: 2023 }, { year: 2025 }], { year: 2025 }, '전년 동기'),
    undefined,
  )
})
test('손실과 0원 기저는 변화 방향을 이름으로 나타내고 이익률 차이는 %p로 쓴다', () => {
  for (const [v, p, label] of [
    [-5, -9, '적자 축소'],
    [-9, -5, '적자 확대'],
    [1, -5, '흑자 전환'],
    [-5, 1, '적자 전환'],
    [0, -5, '손익분기'],
    [1, 0, '흑자 발생'],
    [-1, 0, '적자 발생'],
    [2, 2, '변동 없음'],
    [11, 10, '+10.0%'],
  ]) {
    assert.deepEqual(earningsChange(v, p, 'profit'), { diff: v - p, label })
  }
  assert.equal(earningsChange(null, 1, 'profit'), null)
  assert.equal(earningsChange(7, 3, 'margin').label, '+4.00%p')
  assert.equal(earningsChange(4, 0, 'sales').label, '증감률 제외')
})

test('현금흐름은 중복 차감 없이 유형자산 취득액만 빼고 자본잠식과 미제공은 구분한다', () => {
  assert.deepEqual(
    cashSummary({ operating: 10, investing: -9, capex: 6, equity: 40, liabilities: 80 }),
    { free: 4, liabilityRatio: 200 },
  )
  assert.deepEqual(cashSummary({ operating: 0, capex: 3, equity: -10, liabilities: 5 }), {
    free: -3,
    liabilityRatio: null,
  })
  assert.deepEqual(cashSummary({ operating: 200 }), { free: null, liabilityRatio: null })
})
