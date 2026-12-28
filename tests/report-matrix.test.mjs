import { test } from 'node:test'
import assert from 'node:assert/strict'
import { reportMatrix, reportValue } from '../src/company/reportMatrix.ts'

const report = (year, quarter, profit, consolidated = true) => ({
  year,
  quarter,
  sales: 1000,
  profit,
  net: null,
  margin: profit / 10,
  consolidated,
})
test('실적표는 실제 분기에 맞춰 놓고 같은 분기의 전년 값만 비교한다', () => {
  const r = [
    report(2023, 2, -10),
    report(2023, 4, 5),
    report(2024, 1, 20),
    report(2024, 2, 10),
    report(2024, 4, 4, false),
  ]
  const m = reportMatrix(r, 'profit', true)
  assert.equal(reportMatrix(r, 'profit', false).peaks.profit, 4)
  assert.equal(m.quarterly, true)
  assert.deepEqual(m.columns, ['1분기', '2분기', '3분기', '4분기'])
  assert.deepEqual(
    m.rows[0].cells.map((c) => c?.value),
    [20, 10, undefined, 4],
  )
  assert.equal(m.rows[0].cells[0].change, null)
  assert.equal(m.rows[0].cells[1].change.label, '흑자 전환')
  assert.equal(m.rows[0].cells[1].previous, r[0])
  assert.equal(m.rows[0].cells[3].reason, '연결·별도 기준 다름')
  assert.equal(m.mixed, true)
  assert.equal(m.peaks.profit, 20)
})
test('연간 실적표는 이익률의 단위를 구별하고 공시가 없는 값과 연도는 비워 둔다', () => {
  const r = [report(2020, undefined, 10), report(2022, undefined, 20), report(2023, undefined, -30)]
  const m = reportMatrix(r, 'profit')
  assert.deepEqual(
    m.rows.map((row) => row.year),
    [2023, 2022, 2021, 2020],
  )
  assert.deepEqual(m.rows[2].cells, [null, null, null, null])
  assert.equal(m.rows[1].cells[0].change, null)
  assert.equal(m.rows[0].cells[2].change, null)
  assert.equal(m.rows[0].cells[3].change.label, '-5.00%p')
  assert.equal(m.peaks.profit, 30)
  assert.deepEqual(m.columns, ['매출액', '영업이익', '순이익', '영업이익률'])
  assert.equal(reportValue('profit', null), '—')
  assert.equal(reportValue('profit', 0.2), '0.2억원')
  assert.equal(reportValue('profit', 0.001), '10만원')
  assert.equal(reportValue('sales', 35435.5), '3.5조')
  assert.equal(reportValue('sales', 35435.5, true), '35,435.5억원')
})
