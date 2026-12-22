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
