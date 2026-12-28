import assert from 'node:assert/strict'
import test from 'node:test'
import { fiscalCsv } from '../src/company/fiscalExport.ts'
import {
  fiscalProgress,
  progressDetails,
  spanLabel,
  missingTotal,
} from '../src/company/fiscalProgress.ts'

const source = (year, quarter, sales, profit, overrides = {}) => ({
  year,
  quarter,
  sales,
  profit,
  net: profit,
  margin: -1,
  consolidated: true,
  time: Date.UTC(year, quarter * 3 + 1, 15),
  receipt: String(year) + '05150000' + String(quarter).padStart(2, '0'),
  ...overrides,
})
const end = source(2025, 3, 200, 10)
const older = source(2024, 1, 50, -10)
const data = [
  older,
  source(2024, 2, 50, 5),
  source(2024, 3, 100, -20),
  source(2024, 4, 600, 10),
  source(2025, 1, 50, 0),
  source(2025, 2, 250, 90),
  end,
  source(2025, 4, 1000, 70),
]
test('같은 사업연도의 첫 분기부터 금액을 합산하고 동일한 종료 분기까지만 대조한다', () => {
  const p = fiscalProgress(data.toReversed(), end)
  assert.deepEqual(p.current.total.fields, { sales: 500, profit: 100, net: 100, margin: 20 })
  assert.deepEqual(p.prior.total.fields, { sales: 200, profit: -25, net: -25, margin: -12.5 })
  assert.equal(p.current.total.time, end.time)
  assert.equal(spanLabel(1), '1분기')
  assert.equal(spanLabel(p.end), '1~3분기')
  const sales = progressDetails(p, 'sales')
  assert.equal(sales.result.label, '+150.0%')
  const margin = progressDetails(p, 'margin')
  assert.equal(margin.result.label, '+32.50%p')
  const profit = progressDetails(p, 'profit')
  assert.equal(profit.result.label, '흑자 전환')
  assert.equal(profit.up, 3)
  assert.equal(profit.down, 0)
  assert.equal(profit.result.difference, 125)
  assert.deepEqual(
    profit.largest.map((r) => r.quarter),
    [2],
  )
  assert.deepEqual(
    profit.rows.map((r) => r.single.difference),
    [10, 85, 30],
  )
  assert.deepEqual(
    profit.rows.map((r) => r.cumulative.difference),
    [10, 95, 125],
  )
  assert.deepEqual(fiscalProgress(data, data[4]).current.total.fields, {
    sales: 50,
    profit: 0,
    net: 0,
    margin: 0,
  })
})
test('전년 같은 기간의 누락·중복과 연결 범위 변경을 드러내고 독립적인 분기는 비교한다', () => {
  for (const [rows, issue] of [
    [data.filter((r) => r !== data[1]), /2분기 자료 없음/],
    [[...data, data[1]], /2분기 자료 중복/],
    [
      data.map((r) => (r === data[1] ? { ...r, consolidated: false } : r)),
      /2분기 연결·별도 기준 다름/,
    ],
  ]) {
    const progress = fiscalProgress(rows, end)
    const profit = progressDetails(progress, 'profit')
    assert.equal(profit.count, 2)
    assert.match(profit.result.priorIssue, issue)
    assert.equal(profit.result.difference, null)
    assert.equal(progress.prior.total.time, null)
    assert.deepEqual(
      profit.rows.map((r) => r.single.difference),
      [10, null, 30],
    )
    assert.deepEqual(
      profit.rows.map((r) => r.cumulative.difference),
      [10, null, null],
    )
  }
  assert.throws(() => fiscalProgress(data, { ...end, quarter: 5 }))
})
test('공시의 특정 값만 없으면 다른 지표와 유효한 공개 시점을 유지한다', () => {
  const restated = data.map((r, i) =>
    i === 4 ? { ...r, time: end.time + 900, sales: null, net: Infinity } : r,
  )
  const p = fiscalProgress(restated, end)
  assert.equal(p.current.total.time, end.time + 900)
  assert.deepEqual(p.current.total.fields, { sales: null, profit: 100, net: null, margin: null })
  assert.equal(missingTotal(p.current.total, 'profit'), '')
  assert.match(missingTotal(p.current.total, 'margin'), /1분기 매출액 자료 부족/)
  assert.match(missingTotal(p.current.total, 'net'), /1분기 순이익 자료 부족/)
  assert.equal(progressDetails(p, 'profit').result.difference, 125)
  const zero = source(2026, 1, 0, 30)
  const y = fiscalProgress([zero], zero)
  assert.equal(missingTotal(y.current.total, 'margin'), '매출 합계 0 이하')
  assert.equal(y.current.total.fields.profit, 30)
})
test('연속 5개 사업연도에서 숨은 기간을 채우지 않고 동률과 상쇄를 남긴다', () => {
  const last = source(2026, 2, 0, 5)
  const p = fiscalProgress(
    [
      source(2005, 2, 10, 4),
      source(2025, 1, 10, 5),
      source(2025, 2, 10, -5),
      source(2026, 1, 10, -5),
      last,
    ],
    last,
  )
  assert.deepEqual(
    p.annual.map((a) => a.year),
    [2022, 2023, 2024, 2025, 2026],
  )
  assert.equal(p.annual[0].total.fields.sales, null)
  const info = progressDetails(p, 'profit')
  assert.equal(info.result.difference, 0)
  assert.equal(info.down, 1)
  assert.equal(info.up, 1)
  assert.equal(info.largest.length, 2)
  assert.equal(info.result.label, '변동 없음')
})

test('분기 누적 파일이 판정 기준, 전년 금액 차이, 공개일, 분기 원문을 유지하고 미래 분기는 제외한다', () => {
  const save = (progress) => fiscalCsv({ name: '=X', code: '000123' }, progress, 1797984000)
  const csv = save(fiscalProgress(data, end))
  const [head, ...lines] = csv.slice(1).split('\r\n')
  assert.equal(head.split(',').length, 23)
  assert.equal(lines.length, 2 * 3 * 4)
  assert.ok(!csv.includes(data[7].receipt))
  assert.ok(!csv.includes(data[3].receipt))
  assert.match(lines.at(-1), /"000123","'=X","연결",2025,3,"영업이익률","%",5,25,20,32.5,"%p"/)
  assert.match(lines.at(-3), /"영업이익","억원",10,30,100,125,"억원"/)
  assert.ok(lines.at(-1).includes('rcpNo=' + end.receipt))
  const annual = save(fiscalProgress(data, data.at(-1)))
    .split('\r\n')
    .at(-1)
  assert.ok(annual.includes('rcpNo=' + end.receipt))
  assert.ok(annual.includes('rcpNo=' + data[7].receipt))
  const partial = save(
    fiscalProgress(
      data.filter((r) => r !== data[5]),
      end,
    ),
  )
  assert.match(partial.split('\r\n').at(-3), /"영업이익","억원",10,30,,,"억원",,"2분기 자료 없음"/)
})
