import { test } from 'node:test'
import assert from 'node:assert/strict'
import { priceRange } from '../src/company/priceRange.ts'
import { aggregate, candleChange, dayMs, referenceChanges } from '../src/market/series.ts'

const bar = (i, low = i, high = low + 10, close = low + 5) => ({
  time: i * dayMs,
  open: low,
  high,
  low,
  close,
  volume: 10,
})
test('20·60일 가격 범위는 기준일 이후와 거래 없는 봉을 제외하고 실제 관측 구간을 반환한다', () => {
  const daily = Array.from({ length: 48 }, (_, i) => bar(i + 1))
  daily[31].volume = 0
  daily[34].open = 0
  const r = priceRange(daily, 40 * dayMs, '20일')
  assert.equal(r.count, 20)
  assert.equal(r.first.time, 19 * dayMs)
  assert.equal(r.last.close, 45)
  assert.equal(r.high.high, 50)
  assert.equal(r.low.low, 19)
  assert.ok(Math.abs(r.position - 2600 / 31) < 1e-7)
  assert.equal(r.fromHigh, -10)
  assert.equal(r.partial, false)
  assert.ok(priceRange(daily, 40 * dayMs, '60일').partial)
})
test('52주는 364개 달력 날짜만 포함하고 동률 가격은 가장 최근 날을 선택한다', () => {
  const sample = [bar(1), bar(2, 10, 31), bar(7, 10, 32), bar(364, 17, 32)]
  const r = priceRange(sample, 365 * dayMs, '52주')
  assert.equal(r.count, 3)
  assert.equal(r.last.time, 364 * dayMs)
  assert.equal(r.high.time, 364 * dayMs)
  assert.equal(r.low.time, 7 * dayMs)
  assert.equal(r.partial, false)
  assert.equal(priceRange(sample, 740 * dayMs, '52주'), null)
  assert.equal(priceRange([bar(1, 100, 100, 100)], dayMs, '52주').position, null)
  assert.equal(priceRange([], dayMs, '20일'), null)
})

test('KRX 일봉의 등락만 기준가로 계산하고 집계 봉과 합성 봉에는 적용하지 않는다', () => {
  const old = bar(1, 90, 100, 100)
  const today = { ...bar(2, 1000, 1100, 1100), reference: 1000 }
  assert.deepEqual(candleChange(today, old), { rate: 10, delta: 100, changed: true })
  assert.deepEqual(candleChange(today), { rate: 10, delta: 100, changed: false })
  assert.equal(candleChange(today, old, true).rate, 1000)
  assert.equal(aggregate([today], '주')[0].reference, undefined)
  assert.equal(aggregate([today], '월')[0].reference, undefined)
  assert.equal(aggregate([today], '일')[0].reference, 1000)
  const rows = [old, today, { ...bar(3), reference: today.close }]
  assert.deepEqual(referenceChanges(rows, old.time, today.time), [
    { time: today.time, previous: 100, base: 1000 },
  ])
  assert.deepEqual(referenceChanges(rows, today.time, 3 * dayMs), [])
  assert.equal(priceRange(rows, 3 * dayMs, '20일').changes.length, 1)
})
