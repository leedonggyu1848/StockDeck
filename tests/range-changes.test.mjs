import { test } from 'node:test'
import assert from 'node:assert/strict'
import { dayListings } from '../src/market/catalog.ts'
import { listDefaults, listRows } from '../src/market/stockList.ts'
import { changeValue, rangeChanges } from '../src/market/rangeChanges.ts'
import { rangeChangeCsv } from '../src/market/rangeChangeExport.ts'
import { readLimits } from '../src/market/numericFilters.ts'

function sample(time, values) {
  const activity = {}
  const quotes = values.map(([code, amount, rate, factor = 1, extra = {}]) => {
    activity[code] = { meanVolume: factor ? 1000 / factor : null }
    return {
      code,
      name: '종목' + code,
      time,
      price: 1234,
      market: 'KOSPI',
      volume: 1000,
      amount: amount * 1e8,
      rate,
      ...extra,
    }
  })
  return { time, stocks: dayListings(quotes), history: { days: [time], activity } }
}

const before = sample(1, [
  ['A', 99, -1, 2],
  ['B', 100, 0, 2],
  ['C', 120, 0, 2],
  ['D', 100, -1, 0],
  ['E', 150, 1, 2],
  ['F', 200, 2, 3],
  ['H', 100, 1, 2],
  ['I', 100, 1, 2],
])
const after = sample(2, [
  ['A', 100, 0, 2],
  ['B', 110, 0, 2, { name: '이름 변경' }],
  ['C', 200, 1, 2],
  ['D', 150, 2, 2],
  ['E', 100, 1, 2, { volume: 0 }],
  ['F', 100, -1, 2],
  ['G', 120, 1, 2],
  ['H', 100, 1, 2, { market: 'KOSDAQ' }],
  ['I', 100, 1, 2.00000000001],
])
const options = {
  ...listDefaults,
  order: '거래대금',
  ranges: [
    readLimits('거래대금', '100', '200', true).range,
    readLimits('당일 등락률', '0', '', false).range,
    readLimits('거래량 배수', '2', '', false).range,
  ],
}
const none = new Set()

test('기준일과 이전일 모두 같은 조건으로 판정하고 진입·양일·이탈과 판단 보류를 구분한다', () => {
  const result = rangeChanges(before, after, 'KOSPI', options, none)
  assert.deepEqual(result.counts, {
    '새로 충족': 1,
    '양일 충족': 2,
    '조건 이탈': 1,
    '비교 보류': 4,
  })
  assert.deepEqual([result.start, result.end, result.heldBefore, result.heldAfter], [5, 5, 2, 2])
  assert.deepEqual(
    result.rows.map((r) => r.code),
    ['D', 'G', 'B', 'A', 'I', 'E', 'C', 'H'],
  )
  const row = (code) => result.rows.find((r) => r.code === code)
  assert.equal(row('B').stock.name, '이름 변경')
  assert.equal(row('B').before.stock.name, '종목B')
  assert.deepEqual(
    row('A').before.failed.map((m) => m.result),
    ['하한 미달', '하한 미달'],
  )
  assert.equal(row('C').after.failed[0].result, '상한과 같음')
  assert.equal(row('E').after.issue, '미거래')
  assert.equal(row('G').before.issue, '시세 없음')
  assert.equal(row('D').before.issue, '거래량 배수 자료 부족')
  assert.equal(row('H').after.issue, '다른 시장')
  assert.equal(row('I').after.metrics[2].value, 2)
})

test('날짜별 검색 결과를 복원하며 과거·현재 중 어떤 쪽의 추가 목록 조건도 숫자 이탈로 세지 않는다', () => {
  const codes = new Set(['A', 'B', 'C', 'E', 'H'])
  for (const market of ['전체', 'KOSPI', 'KOSDAQ']) {
    for (const partial of [
      {},
      { onlyStars: true },
      { band: 3 },
      { query: '종목' },
      { ranges: options.ranges.slice(0, 1) },
      { table: '기간 비교', sort: '거래량 배수', filter: '거래량 2배 이상' },
    ]) {
      const filters = { ...options, ...partial }
      const { rows, start, end, heldAfter, heldBefore, counts } = rangeChanges(
        before,
        after,
        market,
        filters,
        codes,
      )
      assert.equal(start, counts['양일 충족'] + counts['조건 이탈'] + heldBefore)
      assert.equal(end, counts['양일 충족'] + counts['새로 충족'] + heldAfter)
      assert.equal(heldAfter + heldBefore, counts['비교 보류'])
      for (const [key, data] of [
        ['before', before],
        ['after', after],
      ]) {
        const list = listRows(data.stocks, market, filters, codes, data.history)
        assert.deepEqual(
          rows
            .filter((r) => r[key].matched)
            .map((r) => r.code)
            .sort(),
          list.map((s) => s.code).sort(),
        )
      }
      if (partial.query && market === '전체')
        assert.equal(rows.find((r) => r.code === 'B').after.issue, '목록 조건에서 제외')
    }
  }
})
test('다른 날짜로 채우지 않고 부족한 열과 등락률 미제공을 0과 구별한다', () => {
  const older = sample(0, [['A', 105, null, 2]])
  const run = (data) =>
    rangeChanges(data, after, '전체', options, none).rows.find((r) => r.code === 'A').before
  assert.equal(run(older).issue, '당일 등락률 자료 부족')
  assert.equal(run({ ...older, time: 1 }).issue, '시세 없음')
  assert.equal(
    run({ ...older, history: before.history }).issue,
    '당일 등락률·거래량 배수 자료 부족',
  )
})

test('조건 반대편으로 반올림되거나 작은 값이 0으로 보일 때만 판정 정밀도까지 표기한다', () => {
  const [amount, , ratio] = options.ranges
  assert.equal(changeValue(1.995, ratio).label, '1.995배')
  assert.equal(changeValue(2.00003, ratio).label, '2배')
  assert.equal(changeValue(199.999, amount).label, '199.999억원')
  assert.equal(changeValue(200.00001, amount).label, '200.00001억원')
  assert.equal(changeValue(0.00000001, amount).label, '0.00000001억원')
  assert.deepEqual(changeValue(3020.456, amount), { label: '3,020.46억원', exact: '3,020.456억원' })
})

test('변화 CSV에 전체 합집합을 한 번씩 기록하고 조건값 0, 부재, 양일 종목명, 판정 사유를 보존한다', () => {
  const market = 'KOSPI'
  const { rows } = rangeChanges(before, after, market, options, none)
  const params = { rows, options, market, previous: 1, time: 2, past: false }
  const file = rangeChangeCsv(params)
  const [header, ...lines] = file.slice(1).split('\r\n')
  assert.equal(lines.length, 8)
  assert.equal(new Set(lines.map((line) => line.split(',')[0])).size, 8)
  assert.match(header, /이전일 거래량 배수\(배\)/)
  assert.match(header, /기준일 당일 등락률 판정/)
  assert.match(lines[0], /"D","비교 보류".*"거래량 배수 자료 부족".*,,"자료 부족"/)
  assert.match(lines[1], /"G".*,,"아니요","시세 없음"/)
  assert.match(lines[2], /"종목B".*"이름 변경".*"공표값"/)
  assert.match(lines[3], /"하한 미달".*,0,"충족",2,"충족"/)
  assert.ok(!file.includes('NaN'))
  assert.ok(!rangeChangeCsv({ ...params, past: true }).includes('공표값'))
  assert.throws(() => rangeChangeCsv({ ...params, time: 3 }))
  assert.throws(() =>
    rangeChangeCsv({ ...params, options: { ...options, ranges: options.ranges.toReversed() } }),
  )
})
