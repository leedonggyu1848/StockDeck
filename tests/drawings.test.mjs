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
import { anchorPoint, anchoredLines } from '../src/chart/drawings/avwap.ts'

const bars = marketBars(samsung, '일')
const g = geometry({ width: 860, height: 600 }, bars, [], { count: 90, offset: 0 })
const a = { time: bars.at(-48).time, price: 62000 }
const b = { time: bars.at(-20).time, price: 66000 }
const create = (kind) => newDrawing(kind, samsung.code, '일', '#112233', a)

test('도형별 표시, 기준점 인식, 좌표 이동과 이전 저장 형식 호환', () => {
  for (const kind of drawingKinds) {
    const d = positionEnd(create(kind), b)
    assert.ok(shapes(g, d).length, tools[kind])
    const origin = kind === 'avwap' ? anchorPoint(bars.at(-48)) : a
    assert.equal(hit(g, d, g.project(origin)), 0, kind)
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

test('Anchored VWAP은 화면 밖 기준 봉을 유지하고 가격축, 선택, 이동 모두 같은 값을 쓴다', () => {
  const d = create('avwap')
  const other = withAnchors(d, [b])
  const avwaps = anchoredLines(bars, '일', [d, other, { ...d, hidden: true }, create('horizontal')])
  assert.equal(avwaps.size, 2)
  const make = (count, offset = 0) =>
    geometry({ width: 820, height: 620 }, bars, [], { count, offset }, { interval: '일', avwaps })
  const full = make(90)
  const recent = make(15)
  const line = shapes(recent, d)[0]
  assert.equal(line.points.length, 15)
  const total = bars.slice(-48).reduce((s, b) => s + ((b.high + b.low + b.close) * b.volume) / 3, 0)
  const expected = total / bars.slice(-48).reduce((s, b) => s + b.volume, 0)
  assert.ok(Math.abs(recent.priceAt(line.points.at(-1).y) - expected) < 1e-6)
  assert.ok(recent.min <= expected && expected <= recent.max)
  assert.equal(hit(recent, d, line.points[7]), 'body')
  assert.deepEqual(shapes(make(15, 60), d), [])
  const from = full.project(anchorPoint(bars.at(-48)))
  const moved = moveDrawing(full, d, 0, from, full.project(b))
  assert.deepEqual(moved.start, anchorPoint(bars.at(-20)))
  assert.deepEqual(shapes(full, moved), shapes(full, other))
  const edge = moveDrawing(full, d, 0, from, { x: full.plotWidth, y: 20 })
  assert.deepEqual(edge.start, anchorPoint(bars.at(-1)))
  assert.deepEqual(readDrawings([edge]), [edge])
  assert.equal(anchoredLines(marketBars(samsung, '5분'), '5분', [d]).size, 0)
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
