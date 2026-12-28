import { test } from 'node:test'
import assert from 'node:assert/strict'
import { valuation } from '../src/company/valuation.ts'

const report = {
  sales: 10.34,
  profit: -1.034,
  margin: -10,
  dividend: 100,
  eps: 6605,
  bps: 63997.24384079774,
  roe: 10,
}
const read = (label, fields = {}, price = 180800) =>
  valuation({ ...report, ...fields }, price).find((m) => m.label === label)

test('투자지표 배수는 반올림 전 주당 금액과 종가를 쓰고 이익률 내역은 원으로 환산한다', () => {
  assert.equal(read('PER').value, '27.37배')
  assert.equal(read('PBR', { bps: 10.234 }, 1000).value, '97.71배')
  assert.equal(read('BPS').value, '63,997.24원')
  assert.equal(read('영업이익률').value, '-10.00%')
  assert.deepEqual(read('영업이익률').inputs, [
    ['영업이익', '-103,400,000원'],
    ['매출액', '1,034,000,000원'],
  ])
  assert.equal(read('배당수익률', {}, 10000).value, '1.00%')
})

test('손실·0원·자료 없음과 유효하지 않은 종가를 각각 구분한다', () => {
  assert.equal(read('EPS', { eps: -23 }).value, '-23원')
  for (const label of ['PER', 'PBR']) {
    for (const n of [-1, 0]) {
      const item = read(label, { eps: n, bps: n })
      assert.equal(item.value, '—')
      assert.match(item.reason, /0원 이하/)
    }
    assert.match(read(label, { eps: null, bps: null }).reason, /확인할 수 없어요/)
  }
  for (const price of [0, -1, Number.NaN, Infinity]) {
    for (const label of ['PER', 'PBR', '배당수익률']) {
      const item = read(label, {}, price)
      assert.equal(item.value, '—')
      assert.match(item.reason, /종가/)
      assert.doesNotMatch(JSON.stringify(item), /∞|NaN|Infinity/)
    }
  }
  assert.equal(read('배당수익률', { dividend: 0 }).value, '0.00%')
  assert.equal(read('배당수익률', { dividend: null }).value, '—')
  assert.match(read('배당수익률', { dividend: null }).reason, /자료가 없어요/)
})

test('계산 근거는 공시의 실제 자본 범위와 유통주식 수만 사용하고 예전 응답은 역산하지 않는다', () => {
  const equityBasis = { parent: true, current: 600, previous: 400, earnings: 50, shares: 30 }
  assert.deepEqual(read('ROE', { equityBasis, net: 900 }).inputs, [
    ['지배기업 소유주 순이익', '50원'],
    ['전기 말 지배기업 소유주 지분', '400원'],
    ['당기 말 지배기업 소유주 지분', '600원'],
    ['평균 자기자본', '500원'],
  ])
  assert.deepEqual(read('BPS', { equityBasis, bps: 20 }).inputs, [
    ['지배기업 소유주 지분', '600원'],
    ['유통주식 수', '30주'],
  ])
  assert.match(
    read('ROE', { roe: null, equityBasis: { ...equityBasis, current: -400 } }).reason,
    /0원 이하/,
  )
  assert.deepEqual(read('ROE').inputs, [])
  assert.deepEqual(read('BPS').inputs, [])
})
