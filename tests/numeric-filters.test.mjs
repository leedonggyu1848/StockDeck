import { test } from 'node:test'
import assert from 'node:assert/strict'
import { dayListings } from '../src/market/catalog.ts'
import {
  applyRanges,
  inRange,
  readLimits,
  readValue,
  rangeText,
  restoreRanges,
  numericFields,
  needsHistory,
  limitText,
} from '../src/market/numericFilters.ts'

const rows = dayListings(
  [100, 250, 0, 200].map((amount, i) => ({
    code: String(i),
    price: 2000,
    name: '기업' + i,
    market: 'KOSPI',
    capitalization: i ? 2000 : 0,
    time: 2,
    volume: i === 2 ? 0 : 5000,
    shares: i === 3 ? 0 : 100000,
    amount: amount * 1e8,
    rate: [0, -2.5, 0, null][i],
  })),
)
const context = {
  days: [2, 1],
  activity: {
    0: { changes: { 5: 0, 20: 10, 60: -12 }, meanAmount: 50e8, meanVolume: 2500 },
    1: { changes: { 5: 2.5, 20: null, 60: null }, meanAmount: 500e8, meanVolume: 25000 },
  },
}
const known = (...args) => readLimits(...args).range

test('숫자 조건은 단위와 0을 유지하고 기준일 불일치·미거래·미제공은 제외한다', () => {
  assert.deepEqual(
    numericFields.map((f) => readValue(rows[1], f, context)),
    [250, 2000, -2.5, 2000, 5000, 5, 2.5, Number.NaN, Number.NaN, 0.2, 0.5],
  )
  assert.equal(readValue(rows[0], '시가총액'), Number.NaN)
  assert.equal(readValue(rows[0], '당일 등락률'), 0)
  assert.equal(readValue(rows[3], '당일 등락률'), Number.NaN)
  assert.equal(readValue(rows[3], '회전율'), Number.NaN)
  assert.equal(readValue(rows[0], '20일 등락률', { ...context, days: [1] }), Number.NaN)
  for (const f of numericFields) assert.equal(readValue(rows[2], f, context), Number.NaN)
})
test('여러 조건의 교집합은 순서에 무관하며 각 단계의 시작·통과·자료 부족 종목 수를 따로 센다', () => {
  const amount = known('거래대금', '100', '250', true)
  const daily = known('당일 등락률', '0', '', true)
  const ratio = known('거래량 배수', '2', '', false)
  const ranges = [amount, daily, ratio]
  assert.equal(needsHistory([amount, daily]), false)
  assert.equal(needsHistory(ranges), true)
  const result = applyRanges(rows, ranges, context)
  assert.deepEqual(result.rows, [rows[0]])
  assert.deepEqual(
    result.stages.map((s) => [s.start, s.missing, s.kept]),
    [
      [4, 1, 2],
      [2, 1, 1],
      [1, 0, 1],
    ],
  )
  assert.deepEqual(applyRanges(rows, ranges.toReversed(), context).rows, result.rows)
  assert.deepEqual(applyRanges(rows, ranges).rows, [])
  assert.equal(rangeText(amount), '거래대금 100억원 이상 250억원 미만')
  assert.equal(rangeText(daily), '당일 등락률 0% 이상')
})
test('범위의 끝점·입력 오차와 쉼표를 구분하고 잘못된 위젯 설정을 거절한다', () => {
  const rule = known('당일 등락률', '-.5', '+10', false)
  assert.ok(inRange(10.000000000000002, rule))
  assert.ok(!inRange(10.000000000000002, { ...rule, exclusive: true }))
  assert.ok(inRange(-0.5, rule))
  assert.equal(known('시가총액', ' 1,000.20 ', '', false).min, 1000.2)
  assert.equal(limitText(1e-8), '0.00000001')
  assert.equal(limitText(null), '')
  assert.deepEqual(readLimits('시가총액', '', '', false), { range: null, issue: '' })
  for (const input of [
    ['종가', '1,00'],
    ['종가', '1.1'],
    ['거래대금', '-1'],
    ['거래량', '1e3'],
    ['거래량', '=12'],
    ['거래량', '0', '0', true],
    ['20일 등락률', '1', '-1'],
    ['거래대금', '0.000000001'],
  ])
    assert.ok(
      readLimits(input[0], input[1], input[2] ?? '', input[3] ?? false).issue,
      input.join(' '),
    )
  assert.deepEqual(restoreRanges(undefined), [])
  assert.deepEqual(restoreRanges([rule]), [rule])
  for (const bad of [
    null,
    '',
    {},
    [null],
    [rule, rule],
    [{ ...rule, field: '없음' }],
    [{ ...rule, min: Number.NaN }],
    [{ ...rule, max: '0' }],
    [{ ...rule, min: 5, max: 4 }],
  ])
    assert.equal(restoreRanges(bad), null)
})
