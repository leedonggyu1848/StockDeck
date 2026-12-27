import { test } from 'node:test'
import { cashReading, cashValue } from '../src/company/cashReading.ts'
import assert from 'node:assert/strict'
import { cashWindows, cashBars, cashPeriod } from '../src/company/cashWindows.ts'

const report = (year, sales, net, operating, capex) => ({
  year,
  sales,
  net,
  consolidated: true,
  details: { operating, capex, cash: 371, investing: -322 },
})
const sample = [
  report(2022, 200, 20, 60, 40),
  report(2023, 300, 25, 15, 40),
  report(2024, 500, -5, 65, 10),
]

test('연간 현금은 같은 기준의 연속된 보고서만 합산하고 매출 100원당 금액은 합계의 비율로 구한다', () => {
  const series = cashWindows(
    [...sample.toReversed(), { ...sample[1], quarter: 4 }, report(2014, 20, 4, null, null)],
    3,
  )
  assert.equal(series.length, 3)
  const last = series.at(-1)
  assert.equal(cashPeriod(last), '2022~2024년')
  assert.equal(last.sales, 1000)
  assert.deepEqual(last.totals, { net: 40, operating: 140, capex: 90, free: 50 })
  assert.deepEqual(last.per100, { net: 4, operating: 14, capex: 9, free: 5 })
  assert.equal(last.issue + last.partial + last.unitIssue, '')
  assert.deepEqual(last.sources, sample)
  assert.equal(series[1].issue, '2021년 연간 현금흐름 자료 없음')
  assert.equal(series[1].totals.net, null)
  assert.equal(cashWindows(sample, 1)[1].totals.free, -25)
})

test('연도가 빠지면 그 자리를 보존하고 다른 기간·중복 자료·연결과 별도를 섞지 않는다', () => {
  const mixed = cashWindows([sample[0], { ...sample[1], consolidated: false }, sample[2]], 3).at(-1)
  assert.match(mixed.issue, /연결·별도/)
  assert.equal(mixed.totals.net, null)
  const duplicate = cashWindows([...sample, sample[0]], 3).at(-1)
  assert.match(duplicate.issue, /두 개/)
  const gap = cashWindows([sample[0], sample[2]], 3)
  assert.equal(gap.length, 3)
  assert.equal(gap[1].report, undefined)
  assert.match(gap[2].issue, /2023/)
  assert.equal(gap[2].totals.operating, null)
  assert.deepEqual(cashWindows([], 1), [])
})

test('항목 누락은 그 항목에 의존한 수치만 비운다. 실제 0과 판매액이 양수가 아닌 경우를 구분한다', () => {
  const series = cashWindows(
    [report(2022, 0, 5, 0, 0), report(2023, 500, null, 70, null), report(2024, null, 1, 0, 25)],
    1,
  )
  const [zero, partial, none] = series
  assert.equal(zero.totals.free, 0)
  assert.match(zero.unitIssue, /0 이하/)
  assert.equal(zero.per100.net, null)
  assert.equal(partial.totals.free, null)
  assert.equal(partial.per100.operating, 14)
  assert.match(partial.partial, /순이익·유형자산 취득/)
  assert.equal(none.totals.free, -25)
  assert.match(none.unitIssue, /매출 자료/)
  assert.equal(none.per100.free, null)
  const all = cashWindows(
    series.map((r) => r.report),
    3,
  ).at(-1)
  assert.deepEqual(all.totals, { net: null, operating: 70, capex: null, free: null })
})
test('유형자산 취득 막대는 영업현금의 끝에서 잉여현금까지 왼쪽으로 이어진다', () => {
  for (const op of [-100, 0, 60])
    for (const capex of [0, 40, 120]) {
      const { zero, bars } = cashBars({ net: 13, operating: op, capex, free: op - capex })
      const [net, operating, investment, free] = bars.map((v) => v.mark)
      assert.equal(net.from, zero)
      assert.equal(operating.from, zero)
      assert.equal(investment.from, operating.to)
      assert.equal(investment.to, free.to)
      assert.ok(investment.to <= investment.from)
      assert.equal(free.from, zero)
      for (const { mark } of bars)
        assert.ok(mark.left >= 0 && mark.width >= 0 && mark.left + mark.width <= 100.000001)
    }
  const none = cashBars({ net: 0, operating: null, capex: 100, free: null })
  assert.deepEqual(
    none.bars.map((v) => v.mark?.width),
    [0, undefined, undefined, undefined],
  )
  assert.equal(none.zero, 50)
})

test('영업활동 자체의 순유출과 취득액 초과를 구분하고 소액을 0으로 해석하지 않는다', () => {
  const read = (net, op, capex) =>
    cashReading(cashWindows([report(2025, 100, net, op, capex)], 1)[0].per100, true)
  assert.match(read(1, -2, 3), /흑자.*2.00원이 순유출/)
  assert.match(read(1, 1, 3), /유형자산 취득액.*2.00원 많아요/)
  assert.match(read(-1, 4, 2), /순손실.*2.00원/)
  assert.match(read(1, 3, 3), /같아요/)
  assert.equal(read(1, null, 3), '')
  assert.match(read(1, 1.00001, 1), /0.01원 미만/)
  assert.equal(cashValue(0, true), '0.00원')
  assert.equal(cashValue(null, true), '—')
  assert.equal(cashWindows([report(2025, 100, 1, 0.1 + 0.2, 0.3)], 1)[0].totals.free, 0)
})
