import test from 'node:test'
import assert from 'node:assert/strict'
import { marketBars } from '../src/market/history.ts'
import { samsung } from '../src/market/catalog.ts'
import { geometry } from '../src/chart/geometry.ts'
import { regression, moveDrawing, translate } from '../src/chart/drawings/math.ts'
import {
  tools,
  drawingKinds,
  newDrawing,
  positionEnd,
  positionResult,
  readDrawings,
  withAnchors,
} from '../src/chart/drawings/model.ts'
import { shapes, hit } from '../src/chart/drawings/shapes.ts'

const bars = marketBars(samsung, '일')
const g = geometry({ width: 860, height: 600 }, bars, [], { count: 90, offset: 0 })
const a = { time: bars.at(-48).time, price: 62000 }
const b = { time: bars.at(-20).time, price: 66000 }
const create = (kind) => newDrawing(kind, samsung.code, '일', '#112233', a)

test('도형별 표시, 기준점 인식, 좌표 이동과 이전 저장 형식 호환', () => {
  for (const kind of drawingKinds) {
    const d = positionEnd(create(kind), b)
    assert.ok(shapes(g, d).length, tools[kind])
    assert.equal(hit(g, d, g.project(a)), 0)
    assert.equal(hit(g, { ...d, hidden: true }, g.project(a)), null)
    assert.deepEqual(readDrawings([d]), [d])
  }
  const old = {
    kind: 'trend',
    code: samsung.code,
    interval: '일',
    color: '#aabbee',
    start: a,
    end: b,
  }
  assert.deepEqual(readDrawings([old])[0].end, b)
  const d = withAnchors(create('triangle'), [a, b, { ...b, price: 61000 }])
  const moved = translate(bars, d, 3, 400)
  assert.equal(moved.points[0].price, 66400)
  assert.equal(moved.end.time, bars.at(-17).time)
  assert.equal(moved.start.time, bars.at(-45).time)
  assert.deepEqual(readDrawings([{ ...d, points: [null] }]), null)
  assert.equal(readDrawings([d, d]), null)
})

test('롱·숏의 목표, 손절과 수량에 따른 손익비, 반대편 손절 드래그 방지', () => {
  for (const kind of ['long', 'short']) {
    const d = positionEnd({ ...create(kind), quantity: 3 }, b)
    assert.deepEqual(positionResult(d), { valid: true, ratio: 2, profit: 12000, loss: 6000 })
    assert.deepEqual(moveDrawing(g, d, 'stop', g.project(a), g.project(d.end)), d)
  }
})

test('선형 회귀 채널과 채널 내부 선택, 피보나치 구성', () => {
  const data = [1, 3, 5, 7].map((close) => ({ close }))
  assert.deepEqual(regression(data, 3, 0), { start: 1, end: 7, slope: 2, deviation: 0 })
  const c = withAnchors(create('parallel'), [a, { ...b, price: 62000 }, b])
  assert.equal(hit(g, c, g.project({ time: bars.at(-30).time, price: 64000 })), 'body')
  const fib = shapes(g, positionEnd(create('fib'), b))
  assert.ok(fib.some((s) => s.kind === 'caption' && s.label === '50% · 64,000'))
})
