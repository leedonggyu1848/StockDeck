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
