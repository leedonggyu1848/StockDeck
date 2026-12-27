import test from 'node:test'
import { moveCsv } from '../src/market/moveExport.ts'
import assert from 'node:assert/strict'
import { indexMoves, moveTable, moveText, moveValue } from '../src/market/dailyMoves.ts'

const row = (code, bps, market = 'KOSPI') => ({ code, bps, market })
const stock = (code, rate, market = 'KOSPI') => ({
  code,
  name: '종목 ' + code,
  market,
  quote: { time: 4, volume: 1, rate },
})
const input = {
  days: [4, 3, 2, 1],
  publishedDay: 4,
  rows: [
    row('A', [0, 100, 'idle', null]),
    row('A', [null, null, null, 200], 'KOSDAQ'),
    row('B', [105, 101, null, -70]),
    row('C', [-100, 'unknown', null, -100]),
    row('D', [-30, -101, 0, 100], 'KOSDAQ'),
    row('Z', [null, null, null, 100]),
  ],
}
const members = [stock('A', 0), stock('B', 1.05)]
const history = indexMoves(input, 4, 'KOSPI')
const table = moveTable(history, members, 0, 4)
test('기준일 종목을 고정하되 과거의 소속 시장, 당시 사라지기 전 종목과 결측 사유를 보존한다', () => {
  assert.deepEqual(
    table.columns.map((c) => c.time),
    [1, 2, 3, 4],
  )
  assert.deepEqual(
    table.columns.map((c) => c.published),
    [false, false, false, true],
  )
  assert.deepEqual(
    table.columns.map((c) => c.market.count),
    [3, 0, 2, 3],
  )
  assert.deepEqual(
    table.columns.map((c) => c.group.count),
    [2, 0, 2, 2],
  )
  assert.deepEqual(
    table.columns.map((c) => c.market.value),
    [-70, Number.NaN, 100.5, 0],
  )
  assert.deepEqual(
    table.columns.map((c) => c.rate),
    [65, Number.NaN, 100.5, 52.5],
  )
  assert.deepEqual(
    table.columns.map((c) => c.gap),
    [135, Number.NaN, 0, 52.5],
  )
  assert.equal(table.rows[0].cells[0].market, 'KOSDAQ')
  assert.equal(table.rows[0].cells[1].reason, '미거래')
  assert.equal(table.rows[1].cells[1].reason, '시세 없음')
  assert.equal(table.rows[0].cells[3].rate, 0)
  assert.equal(moveTable(history, [stock('C', -1)], 1, 1).rows[0].cells[0].reason, '등락률 미제공')
  const all = moveTable(indexMoves(input, 4, '전체'), members, 0, 4)
  assert.deepEqual(
    all.columns.map((c) => c.market.count),
    [5, 1, 3, 4],
  )
  assert.deepEqual(
    all.columns.map((c) => c.market.value),
    [100, 0, 100, -15],
  )
})
test('시장 중앙값과 같으면 상회 일수에서 제외하고 부호가 갈리는 날을 따로 센다', () => {
  assert.deepEqual(table.above, { count: 3, positive: 2 })
  assert.deepEqual(table.up, { count: 3, positive: 3 })
  assert.deepEqual(table.rows[0].above, { count: 3, positive: 1 })
  assert.deepEqual(table.rows[0].up, { count: 3, positive: 2 })
  assert.deepEqual(table.rows[1].above, { count: 3, positive: 2 })
  assert.equal(moveValue(table.rows[1].cells[2], '시장과 차이'), 0.5)
  assert.equal(moveValue(table.rows[1].cells[2], '하루 등락률'), 101)
  assert.equal(moveText(-0.5, '%p'), '-0.005%p')
  assert.equal(moveText(100.5), '+1.005%')
  assert.equal(moveText(0), '0.00%')
  assert.equal(moveText(Number.NaN), '—')
})
test('표의 날짜 이동에는 기준일 이후나 중간에 생략한 종목별 전일이 섞이지 않는다', () => {
  const early = moveTable(history, members, 2, 10)
  assert.deepEqual(
    early.columns.map((c) => c.time),
    [1, 2],
  )
  assert.equal(early.rows[0].cells[0].gap, 270)
  assert.ok(Number.isNaN(early.rows[0].cells[1].gap))
  assert.deepEqual(early.rows[1].up, { count: 1, positive: 0 })
  assert.deepEqual(early.rows[1].above, { count: 1, positive: 0 })
  const other = moveTable(indexMoves(input, 4, 'KOSDAQ'), [stock('D', -0.3, 'KOSDAQ')], 0, 4)
  assert.deepEqual(
    other.columns.map((c) => c.market.value),
    [150, 0, -101, -30],
  )
})
test('순서와 시장, 중복 및 시세가 일치하지 않는 등락표는 표시하지 않는다', () => {
  const invalid = [
    { days: [4, 1, 2, 3] },
    { days: [4, 3, 2, 2] },
    { publishedDay: 5 },
    { rows: [...input.rows, row('A', [1, null, null, null], 'KOSDAQ')] },
    { rows: [row('X', [2])] },
    { rows: [row('X', ['none', 2, 3, 4])] },
    { rows: [row('X', [2, 3, 4, 5], 'KONEX')] },
    { rows: [row('X', [Number.NaN, 3, 4, 5])] },
  ]
  for (const fields of invalid) assert.throws(() => indexMoves({ ...input, ...fields }, 4, '전체'))
  assert.throws(() => indexMoves(input, 5, '전체'))
  for (const members of [
    [stock('A', 1)],
    [stock('B', 1.05, 'KOSDAQ')],
    [stock('A', 0), stock('A', 0)],
    [stock('Z', 0)],
    [],
  ])
    assert.throws(() => moveTable(history, members, 0, 4))
})

test('등락표 파일은 기준일과 관측일의 시장, 분모와 차이를 따로 남긴다', () => {
  const [header, ...rows] = moveCsv(table, 10, '거래대금 순').slice(1).split('\r\n')
  assert.equal(header.split(',').length, 23)
  assert.equal(rows.length, 8)
  assert.match(
    rows[0],
    /,11,"거래대금 순","A","종목 A","KOSPI","1970-01-01","KOSDAQ",2,,"KOSPI",3,-0.7,2.7,2,2,0.65,1.35,1,0,1,/,
  )
  assert.match(rows[1], /,"KOSPI",,"미거래","KOSPI",0,,,2,0,,,0,0,0,/)
  assert.match(rows[3], /,"KOSPI",0,,"KOSPI",3,0,0,2,2,0.525,0.525,1,1,0,"공표값",/)
  assert.match(rows[5], /,,,"시세 없음",/)
  assert.match(rows[6], /,1.01,,"KOSPI",2,1.005,0.005,/)
  assert.ok(rows.every((r) => !r.includes('NaN')))
})
