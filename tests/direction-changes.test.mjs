import test from 'node:test'
import assert from 'node:assert/strict'
import { directionChanges, directionShare } from '../src/market/directionChanges.ts'
import { directionCsv } from '../src/market/directionExport.ts'

const base = Date.UTC(2026, 11, 18)
const time = Date.UTC(2026, 11, 21)
const row = (code, rate, date, amount = 10, market = 'KOSPI') => ({
  code,
  market,
  name: (date === time ? '현재' : '전일') + code,
  quote: { time: date, volume: amount > 0 ? 1 : 0, amount, rate },
})
const context = {
  days: [time, base],
  breadth: [
    { time: base, market: 'KOSPI', up: 2, flat: 1, down: 3, amount: 70 },
    { time, market: 'KOSPI', up: 3, flat: 1, down: 1, amount: 60 },
    { time, market: 'KOSDAQ', up: 0, flat: 0, down: 1, amount: 10 },
  ],
}
const a = [1, 0, -5, -2, -1, 3, null].map((v, i) => row('00' + i, v, base))
const b = [0, 1, 0.01, -1, 1].map((v, i) => row('00' + i, v, time, i === 4 ? 20 : 10))
b.push(row('005', -3, time, 10, 'KOSDAQ'), row('006', 1, time, 0))
const compare = (market = '전체') => directionChanges(context, market, time, a, b)

test('두 거래일의 행·열 합계와 상승으로 바뀐 수에서 이탈한 수를 뺀 변화가 일치한다', () => {
  const d = compare()
  assert.equal(d.rows.length, 6)
  assert.deepEqual(d.before, { 상승: 2, 보합: 1, 하락: 3 })
  assert.deepEqual(d.after, { 상승: 3, 보합: 1, 하락: 2 })
  assert.deepEqual(
    d.cells.map((c) => c.count),
    [0, 1, 1, 1, 0, 0, 2, 0, 1],
  )
  assert.equal(d.entered, 3)
  assert.equal(d.left, 2)
  assert.equal(d.entered - d.left, d.after.상승 - d.before.상승)
  assert.deepEqual(
    d.cells[6].members.map((r) => r.after.code),
    ['004', '002'],
  )
})

test('미거래·등락률 누락과 하루만 소속된 종목을 제외하고 이전과 이후의 이름과 시장을 보존한다', () => {
  const kospi = compare('KOSPI')
  assert.deepEqual([kospi.onlyBefore, kospi.onlyAfter, kospi.rows.length], [1, 0, 5])
  const kosdaq = compare('KOSDAQ')
  assert.deepEqual([kosdaq.onlyBefore, kosdaq.onlyAfter, kosdaq.rows.length], [0, 1, 0])
  const file = directionCsv(compare(), false).split('\r\n')
  assert.equal(file.length, 7)
  assert.match(file[1], /^"004","전체","2026-12-18","2026-12-21","하락","상승"/)
  assert.match(
    file.at(-1),
    /전일005","KOSPI",3,"전일 대비 금액으로 계산",10,"현재005","KOSDAQ",-3,"공표값"/,
  )
  assert.doesNotMatch(directionCsv(compare(), true), /공표값/)
})

test('중복, 날짜 오류, 시장 요약 불일치, 직전 거래일 누락 시 비교를 중단한다', () => {
  const check = (prev) => directionChanges(context, '전체', time, prev, b)
  assert.throws(() => check([...a, a[0]]), /일치/)
  assert.throws(() => check([row('001', 1, time)]), /일치/)
  assert.throws(() => check(a.slice(1)), /일치/)
  assert.throws(() => check(a.slice(0, -1)), /일치/)
  assert.throws(() => directionChanges(context, '전체', base, a, b), /직전 거래일/)
  assert.throws(() => directionChanges(context, '전체', time + 1, a, b), /직전 거래일/)
})
test('분모가 없으면 비율을 비우고 반올림으로 0% 또는 100%로 오해하지 않게 한다', () => {
  assert.equal(directionShare(0, 0), '—')
  assert.equal(directionShare(0, 3), '0.0%')
  assert.equal(directionShare(2, 3), '66.7%')
  assert.equal(directionShare(1, 2600), '<0.1%')
  assert.equal(directionShare(2599, 2600), '>99.9%')
  assert.equal(directionShare(2600, 2600), '100.0%')
})
