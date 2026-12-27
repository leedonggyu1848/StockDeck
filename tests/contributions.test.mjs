import { test } from 'node:test'
import assert from 'node:assert/strict'
import { dayListings } from '../src/market/catalog.ts'
import { describeWeight, impactText } from '../src/market/impactReading.ts'
import { contributions, contributionFields, leaveOut } from '../src/market/contributions.ts'

const stocks = (time, entries) =>
  dayListings(
    entries.map(([code, price, capitalization, props]) => ({
      code,
      name: '종목' + code,
      market: 'KOSPI',
      time,
      volume: 1,
      price,
      capitalization,
      rate: 0,
      previous: 100,
      ...props,
    })),
  )
const yesterday = stocks(10, [
  ['A', 200, 80, { volume: 0 }],
  ['B', 100, 10],
  ['C', 100, 10],
])
const today = stocks(20, [
  ['C', 120, 80],
  ['B', 120, 60],
  ['A', 90, 5],
])
const same = (actual, expected) =>
  assert.ok(Math.abs(actual - expected) < 1e-10, [actual, expected].join(' ≠ '))

test('시총 가중과 단순 평균은 같은 표본에서 전일 시총과 당일 등락 기준가로 계산한다', () => {
  const data = contributions(today, yesterday, '전체', 20, 10)
  assert.equal(data.capital, 100)
  assert.deepEqual(
    data.rows.map((r) => r.stock.code),
    ['A', 'B', 'C'],
  )
  assert.deepEqual(
    data.rows.map((r) => r.rate),
    [-10, 20, 20],
  )
  assert.deepEqual(
    data.rows.map((r) => r.weight),
    [0.8, 0.1, 0.1],
  )
  assert.equal(data.up, 2)
  assert.equal(data.down, 1)
  same(data.totals['시총 가중'], -4)
  same(data.totals['단순 평균'], 10)
  same(data.totals['차이'], -14)
  for (const k of contributionFields)
    same(
      data.rows.reduce((s, r) => s + r.impact[k], 0),
      data.totals[k],
    )
  const { removed, remaining, weight, count } = leaveOut(data, (r) => r.order === 1)
  same(removed['시총 가중'], -8)
  same(weight, 0.8)
  assert.equal(count, 2)
  same(remaining['시총 가중'], 20)
  same(remaining['단순 평균'], 20)
  same(remaining['차이'], 0)
  assert.ok(Number.isNaN(leaveOut(data, () => true).remaining['시총 가중']))
})

test('서로 다른 시장·날짜와 거래하지 않은 종목·자료가 비는 이유를 각각 집계한다', () => {
  const before = stocks(10, [
    ['D', 10, 100, { market: 'KOSDAQ' }],
    ['E', 10, 0],
  ])
  const after = stocks(20, [
    ['A', 100, 3, { volume: 0 }],
    ['B', 100, 3, { previous: 0 }],
    ['C', 100, 3],
    ['D', 100, 3],
    ['E', 100, 3],
    ['F', 100, 3, { time: 30 }],
  ])
  const data = contributions(after, before, '전체', 20, 10)
  assert.equal(data.rows.length, 0)
  assert.deepEqual(
    data.excluded.map((r) => r.reason),
    ['미거래', '등락 기준가 없음', '전일 시세 없음', '시장 변경', '전일 시총 없음'],
  )
  assert.ok(Number.isNaN(data.totals['단순 평균']))
  assert.equal(contributions(today, yesterday, 'KOSDAQ', 20, 10).excluded.length, 0)
  assert.equal(contributions(today, yesterday, '전체', 20, 11).rows.length, 0)
  assert.equal(contributions(today, yesterday, '전체', 10, 20).rows.length, 0)
})

test('하루 등락률을 반올림하기 전에 가중하고 실제 0과 자료 부재를 구분한다', () => {
  const quotes = stocks(20, [
    ['A', 40001, 100, { previous: 40000 }],
    ['B', 100, 50],
  ])
  const data = contributions(quotes, yesterday, 'KOSPI', 20, 10)
  same(data.rows[0].rate, 0.0025)
  same(data.rows[1].rate, 0)
  same(data.totals['시총 가중'], (0.0025 * 80) / 90)
  same(data.totals['단순 평균'], 0.00125)
  const removed = leaveOut(data, (r) => r.stock.code === 'A')
  same(removed.remaining['시총 가중'], 0)
})

test('여러 종목을 뺄 때 제외 그룹 기여도와 나머지 재산출값이 원래 평균을 복원한다', () => {
  const prev = stocks(
    10,
    Array.from({ length: 210 }, (_, i) => ['T' + i, 100, i * i + 1]),
  )
  const fresh = stocks(
    20,
    prev.map((r, i) => [r.code, 90 + (i % 23), 1]),
  )
  const data = contributions(fresh, prev, '전체', 20, 10)
  for (const n of [0, 1, 3, 5, 10, 100, 209]) {
    const { count, remaining, removed, weight } = leaveOut(data, (r) => r.order <= n)
    same(data.totals['시총 가중'], removed['시총 가중'] + (1 - weight) * remaining['시총 가중'])
    same(data.totals['단순 평균'], removed['단순 평균'] + (count / 210) * remaining['단순 평균'])
  }
})

test('반대 방향의 평균과 작은 기여도, 0, 자료 부재를 구분해 설명한다', () => {
  const data = contributions(today, yesterday, '전체', 20, 10)
  assert.match(describeWeight(data), /절반 넘는 종목이 올랐지만/)
  assert.match(describeWeight({ ...data, up: 1 }), /방향이 바뀌어요/)
  assert.equal(impactText(1e-14), '0.0000%p')
  assert.equal(impactText(-0.00001), '−(0.0001%p 미만)')
  assert.equal(impactText(0.00001, '%', 2, false), '0.01% 미만')
  assert.equal(impactText(Number.NaN), '—')
})
