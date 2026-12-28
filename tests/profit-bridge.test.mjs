import { test } from 'node:test'
import assert from 'node:assert/strict'
import { profitBridge } from '../src/company/profitBridge.ts'
const report = (sales, profit, consolidated = true) => ({ sales, profit, consolidated })

test('영업이익 증감은 이전 이익률로 계산한 매출 변화분과 이번 매출에 적용한 이익률 변화분으로 나뉜다', () => {
  const b = profitBridge(report(100, 10), report(120, 24))
  assert.deepEqual([b.salesEffect, b.atPriorMargin, b.marginEffect, b.change], [2, 12, 12, 14])
  assert.equal(b.zero, 0)
  assert.deepEqual(
    b.steps.map((s) => [s.from, s.to]),
    [
      [0, 10],
      [10, 12],
      [12, 24],
      [0, 24],
    ],
  )
  const constant = profitBridge(report(102.75, 41.1), report(1.8, 0.72))
  assert.equal(constant.marginEffect, 0)
  assert.equal(profitBridge(report(5, 0), report(4, -1)).salesEffect, 0)
})
test('매출 증가 중 적자 확대와 흑자 전환, 영업이익 전부 0을 공통 0선에서 표현한다', () => {
  for (const [a, b, c, d] of [
    [100, -10, 200, 25],
    [100, -15, 200, -30],
    [200, 20, 100, -30],
    [33, 0, 42, 0],
    [10, 1, 10, 1],
    [3008709.03, 327259.61, 3336059.38, 436010.51],
  ]) {
    const m = profitBridge(report(a, b), report(c, d))
    assert.ok(Math.abs(m.salesEffect + m.marginEffect - (d - b)) < 1e-8)
    assert.ok(Math.abs(m.marginEffect - c * (d / c - b / a)) < 1e-8)
    for (const step of m.steps) {
      assert.ok(step.left >= 0 && step.left + step.width <= 100 + 1e-10)
      assert.ok(step.end >= 0 && step.end <= 100)
    }
  }
  const turn = profitBridge(report(100, -10), report(200, 25))
  assert.deepEqual([turn.salesEffect, turn.marginEffect], [-10, 45])
  assert.ok(turn.zero > 0 && turn.zero < 100)
  assert.equal(profitBridge(report(5, 0), report(1, 0)).zero, 50)
})
test('비교할 수 없는 회계 기준·매출·영업이익은 분해하지 않는다', () => {
  const valid = report(100, 12)
  for (const bad of [
    report(0, 1),
    report(-1, 2),
    report(null, 1),
    report(1, null),
    report(2, Number.NaN),
    report(Number.POSITIVE_INFINITY, 2),
    report(3, 0, false),
  ]) {
    assert.equal(profitBridge(bad, valid), null)
    assert.equal(profitBridge(valid, bad), null)
  }
})
