import {
  profitMilestones,
  groupEvents,
  comparisonRows,
  indicatorIndex,
} from '../src/company/indicatorAnalysis.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { history, normalize, changeAt } from '../src/company/indicators.ts'

const time = Date.UTC(2025, 4, 15)
const day = 86400000
const bars = [time - 365 * day, time - day, time, time + day].map((time, i) => ({
  time,
  close: 100 + i,
  volume: 10,
  cap: 2e10,
  amount: 1e8,
  shares: 1000,
}))
const report = {
  time,
  year: 2024,
  consolidated: true,
  eps: 10,
  bps: 25,
  sales: 50,
  profit: 5,
  net: 3,
  margin: 10,
  dividend: 1,
  details: { operating: 3, capex: 4, equity: 5, liabilities: 10 },
}
test('지표는 공시일 이전에 노출되지 않고 늦은 정정이 최신 연도를 덮지 않는다', () => {
  const rows = history({
    bars,
    annual: [report, { ...report, time: time + day, year: 2023, eps: -1 }],
    basis: '연간',
  })
  assert.equal(rows[1].values.per, null)
  assert.equal(rows[2].values.per, 10.2)
  assert.equal(rows[3].values.per, 10.3)
  assert.equal(rows[2].values.psr, 4)
  assert.equal(rows[2].values.debtRatio, 200)
  assert.equal(rows[2].values.fcf, -1)
  assert.equal(rows[2].values.cap, 200)
  assert.equal(rows[2].values.amount, 1)
  assert.equal(
    history({ bars, annual: [{ ...report, eps: -1 }], basis: '연간' })[2].values.per,
    null,
  )
})
test('1년 전 종가와 전년 동기 실적을 비교하고 누적 수급은 표시 기간에서 시작한다', () => {
  const flows = bars.map(({ time }) => ({ time, institute: 7 }))
  const rows = history({
    bars,
    annual: [{ ...report, time: time - day, year: 2023, sales: 40 }, report],
    flows: flows.slice(0, 3),
    basis: '연간',
    start: time,
  })
  assert.equal(rows.length, 2)
  assert.equal(changeAt(rows[0], 'price'), 2)
  assert.equal(changeAt(rows[0], 'sales'), 25)
  assert.equal(rows[0].values.institute, 7)
  assert.equal(rows[1].values.institute, undefined)
})
test('TTM은 네 분기가 공개된 날부터 표시하며 기준일을 통일해 지수화한다', () => {
  const quarters = [1, 2, 3, 4].map((quarter) => ({
    ...report,
    quarter,
    time: time + (quarter - 4) * day,
  }))
  const rows = history({ bars, annual: [], quarters, basis: 'TTM' })
  assert.equal(rows[1].values.sales, undefined)
  assert.equal(rows[2].values.sales, 200)
  const indexed = normalize(rows, ['sales', 'price'])
  assert.equal(indexed[1].values.price, null)
  assert.equal(indexed[2].values.price, 100)
  assert.equal(indexed[2].values.sales, 100)
  assert.equal(normalize([{ values: { profit: -1 } }], ['profit']), null)
})

test('동일 보고서는 한 번만 표시하고 연결 기준이 바뀌면 실적 전환을 비교하지 않는다', () => {
  const loss = { profit: -1, consolidated: true }
  const rows = [
    loss,
    loss,
    { ...report, profit: 3 },
    { ...report, profit: 4 },
    loss,
    { ...report, consolidated: false },
  ].map((report) => ({ report }))
  assert.deepEqual(
    [...profitMilestones(rows)],
    [
      [2, '영업이익 흑자 전환'],
      [3, '조회 기간 영업이익 최고치 경신'],
      [4, '영업이익 적자 전환'],
    ],
  )
})
test('지표 날짜 선택은 거래 사이에서 직전 값을 사용하고 기간 밖에서는 선택을 해제한다', () => {
  assert.equal(indicatorIndex([], null), -1)
  assert.equal(indicatorIndex(bars, null), 3)
  assert.equal(indicatorIndex(bars, time + 1), 2)
  assert.equal(indicatorIndex(bars, time - 400 * day), -1)
  assert.equal(indicatorIndex(bars, time + 2 * day), -1)
  const rows = history({ bars, annual: [report], basis: '연간' })
  assert.equal(comparisonRows(rows, ['price'], '실제 수치'), null)
  assert.equal(comparisonRows(rows, ['price'], '시작점 100')[0].values.price, 100)
  assert.equal(comparisonRows(rows, ['price'], '전년 대비')[2].values.price, 2)
})

test('이벤트의 위치는 추이와 같은 거래일 축을 따르고 같은 날과 가까운 날만 묶는다', () => {
  const items = [100, 51, 50, 50, 0, 50, 50, 50, 50, 58, 65].map((index, id) => ({ index, id }))
  const groups = groupEvents(items, 100, 500)
  assert.deepEqual(
    groups.map((g) => [g.left, g.items.length]),
    [
      [0, 1],
      [50, 7],
      [58, 1],
      [65, 1],
      [100, 1],
    ],
  )
  assert.deepEqual(
    groupEvents(items, 100, 100).map((g) => g.left),
    [0, 50, 100],
  )
  assert.deepEqual(groupEvents([{ index: 0 }], 0, 100), [{ left: 50, items: [{ index: 0 }] }])
  assert.equal(groupEvents(items, 100, 4000).find((g) => g.left === 50).items.length, 6)
  assert.deepEqual(
    groups.flatMap((g) => g.items).toSorted((a, b) => a.id - b.id),
    items,
  )
})
