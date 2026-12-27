import { test } from 'node:test'
import assert from 'node:assert/strict'
import { marketCsv } from '../src/market/export.ts'
import { dayListings } from '../src/market/catalog.ts'
import { dayMs } from '../src/market/series.ts'

const time = Date.UTC(2025, 7, 11)
const stocks = dayListings(
  Array.from({ length: 36 }, (_, i) => ({
    time,
    code: String(i).padStart(6, '0'),
    name: i === 0 ? ' +이름,"예시"' : '주식' + i,
    market: 'KOSDAQ',
    price: 1100,
    previous: 1200,
    rate: i === 0 ? null : -8.33,
    capitalization: 12.34567891,
    volume: 10,
    shares: 112233,
    amount: 12347,
  })),
)
test('시장 CSV는 목록 전체와 순서를 보존하고 원 단위, 결측, 수식 문자를 구분한다', () => {
  const rows = marketCsv(stocks.toReversed(), false).split('\r\n')
  assert.equal(rows.length, 37)
  assert.match(rows[0], /^\uFEFF"기준일\(KST\)"/)
  assert.match(
    rows[1],
    /"2025-08-11","KOSDAQ","000035","주식35",1100,1200,-100,-8.33,"공표값",12347,10,1234567891,112233/,
  )
  assert.match(rows.at(-1), /"000000","' \+이름,""예시""",1100,1200,-100,,"미제공",/)
  assert.doesNotMatch(rows.join(''), /NaN|undefined|null/)
  assert.throws(() => marketCsv([...stocks, { ...stocks[1], quote: { time: time - dayMs } }], true))
})
test('과거 기간 비교 CSV는 실제 비교일과 기준가 변경, 누적 등락률과 누락값을 유지한다', () => {
  const days = Array.from({ length: 21 }, (_, i) => time - i * dayMs)
  const context = {
    days,
    activity: {
      '000001': {
        changes: { 5: 0, 20: 10, 60: null },
        meanVolume: null,
        meanAmount: 12347,
        rebase: { time: days[8], base: 1000, previous: 100 },
      },
    },
  }
  const [header, row] = marketCsv([stocks[1]], true, context).split('\r\n')
  assert.equal(header.split(',').length, row.split(',').length)
  assert.match(header, /20거래일 누적 등락률/)
  assert.match(row, /전일 대비 금액으로 계산/)
  assert.match(row, /"2025-08-06","2025-07-22",,0,10,,,1,"2025-08-03",100,1000,$/)
  const partial = marketCsv([stocks[1]], true, { ...context, missingWeekday: time - 21 * dayMs })
  assert.match(partial, /미확인 평일/)
  assert.match(partial, /"2025-07-21"$/)
  assert.throws(() => marketCsv(stocks, false, { ...context, days: days.slice(1) }))
})
test('수치 조건에 따른 시장 CSV는 조건과 계산값을 함께 남기고 불일치는 거절한다', () => {
  const ranges = [
    { field: '거래대금', min: 0, max: 1, exclusive: true },
    { field: '당일 등락률', min: null, max: 0, exclusive: false },
  ]
  const text = marketCsv(stocks.slice(1, 2), false, undefined, ranges)
  assert.match(text, /조건값 거래대금\(억원\).*조건값 당일 등락률\(%\)/)
  assert.match(text, /"거래대금 0억원 이상 1억원 미만 · 당일 등락률 0% 이하",0.00012347,-8.33$/)
  assert.throws(() => marketCsv(stocks, false, undefined, ranges))
})
