import { measureGuide, measureOrder } from '../src/market/measureGuide.ts'
import {
  annualComparison,
  comparisonYears,
  publishedAnnual,
} from '../src/company/annualComparison.ts'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  comparisonScale,
  exactAmount,
  measurement,
  priceMeasures,
} from '../src/market/comparison.ts'

const stocks = [4, -3, 0].map((rate, i) => ({
  code: String(i),
  price: 100 + i,
  capitalization: i + 0.4,
  quote: { time: 100, rate, volume: 32, shares: i * 50, amount: 2000 },
}))
const context = {
  days: [100],
  activity: {
    0: { changes: { 5: 1, 20: null, 60: 5 }, meanVolume: 8, meanAmount: 1000 },
    1: { changes: { 5: -3, 20: 3, 60: -5 }, meanVolume: null, meanAmount: 500 },
  },
}

test('시세 비교는 첫 종목의 같은 기간만 기준으로 쓰고 기간·평균이 없으면 비운다', () => {
  const rows = priceMeasures(stocks, context, false)
  const changes = priceMeasures(stocks, context, true)
  const values = (rows, name) => rows.find((r) => r.name === name).values
  assert.deepEqual(values(rows, '당일 등락률'), [4, -3, 0])
  assert.deepEqual(values(changes, '당일 차이'), [0, -7, -4])
  assert.deepEqual(values(changes, '5일 차이'), [0, -4, Number.NaN])
  assert.ok(values(changes, '20일 차이').every(Number.isNaN))
  assert.deepEqual(values(rows, '거래량 배수'), [4, Number.NaN, Number.NaN])
  assert.deepEqual(values(changes, '거래대금 배수'), [2, 4, Number.NaN])
  assert.deepEqual(values(changes, '회전율'), [Number.NaN, 64, 32])
  assert.equal(values(rows, '시가총액')[0], 40000000)
  assert.ok(
    values(priceMeasures(stocks, { ...context, days: [99] }, false), '5일 등락률').every(
      Number.isNaN,
    ),
  )
})

test('비교표의 막대는 행별 같은 축에서 부호와 0, 결측을 구별한다', () => {
  const { bars } = comparisonScale({ unit: 'change', values: [-1, 2, 0, Number.NaN] })
  assert.deepEqual(bars, [
    { left: '25%', width: '25%' },
    { left: '50%', width: '50%' },
    { left: '50%', width: '0%' },
    null,
  ])
  assert.equal(comparisonScale({ unit: 'amount', values: [1, 2] }).bars[0].width, '50%')
  assert.equal(comparisonScale({ unit: 'percent', values: [0, 0] }).bars[1].width, '0%')
  assert.equal(measurement(3.4, 'difference'), '+3.40%p')
  assert.equal(measurement(-1, 'change'), '-1.00%')
  assert.equal(measurement(Number.NaN, 'multiple'), '—')
  assert.equal(exactAmount(120000003, 'amount'), '120,000,003원')
})

test('사업연도 비교는 시세 이후 공시와 다른 연도 자료를 제외하고 연결·별도 차이를 알린다', () => {
  const rows = [
    { year: 2023, time: 1, consolidated: true },
    { year: 2024, time: 3, consolidated: false },
    { year: 2024, time: 5, consolidated: true },
  ]
  assert.deepEqual(comparisonYears(Date.UTC(2017, 0, 1)), [2016, 2015])
  assert.equal(publishedAnnual(rows, 2024, 2), undefined)
  assert.equal(publishedAnnual(rows, 2024, 3), rows[1])
  assert.equal(publishedAnnual(rows, 2024, 10), rows[2])
  assert.equal(annualComparison([undefined, rows[1], rows[2]]).mixed, true)
  assert.equal(annualComparison([undefined, rows[1]]).mixed, false)
})

test('사업보고서 금액은 억원에서 원으로만 변환하며 분모가 없는 비율과 자료 없음은 비운다', () => {
  const { rows, count } = annualComparison([
    {
      sales: 90,
      profit: -1,
      net: 0,
      roe: null,
      eps: 110,
      bps: 320.154,
      dividend: 0,
      details: { operating: 5, capex: 7, equity: 40, liabilities: 60 },
    },
    { sales: null, details: { operating: 4, liabilities: 7, equity: -4 } },
    undefined,
  ])
  assert.equal(count, 2)
  const values = (name) => rows.find((r) => r.name === name).values
  const n = Number.NaN
  assert.deepEqual(values('영업이익'), [-100000000, n, n])
  assert.deepEqual(values('잉여현금흐름'), [-200000000, n, n])
  assert.deepEqual(values('순이익'), [0, n, n])
  assert.deepEqual(values('주당배당금'), [0, n, n])
  assert.deepEqual(values('부채비율'), [150, n, n])
  assert.equal(measurement(values('BPS')[0], 'perShare'), '320.15원')
})

test('매출 100원 환산은 실제 매출액과 같은 단위의 금액을 사용하고 모든 행에서 축을 공유한다', () => {
  const { rows } = annualComparison(
    [
      { sales: 250, profit: 75, net: -25, details: { operating: 50, capex: 30 } },
      { sales: 0, profit: 9, net: 0 },
      { sales: -5, profit: 2 },
      undefined,
    ],
    true,
  )
  assert.equal(rows.length, 6)
  assert.deepEqual(
    rows.map((r) => r.values[0]),
    [100, 30, -10, 20, 12, 8],
  )
  assert.ok(rows.every((r) => r.values.slice(1).every(Number.isNaN)))
  const axis = rows.flatMap((r) => r.values)
  assert.equal(comparisonScale(rows[1], axis).bars[0].width, '15%')
  assert.equal(comparisonScale(rows[2], axis).bars[0].left, '45%')
  assert.equal(measurement(12.357, 'perHundred'), '12.36원')
  const large = annualComparison([{ sales: 20, profit: 30 }], true)
  assert.equal(large.rows[1].values[0], 150)
})

test('비교표의 모든 항목에 풀이가 있고 결측과 동률은 원래의 상대 순서를 유지한다', () => {
  const rows = [
    ...priceMeasures(stocks, context, false),
    ...priceMeasures(stocks, context, true),
    ...annualComparison([]).rows,
    ...annualComparison([], true).rows,
  ]
  for (const row of rows) assert.ok(measureGuide(row, '삼성전자').length > 20, row.name)
  const values = [-0.3, Number.NaN, 0, 1, Number.NaN, -0.3, 1]
  assert.deepEqual(measureOrder(values, true), [3, 6, 2, 0, 5, 1, 4])
  assert.deepEqual(measureOrder(values, false), [0, 1, 2, 3, 4, 5, 6])
})
