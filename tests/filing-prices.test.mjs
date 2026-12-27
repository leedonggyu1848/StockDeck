import { test } from 'node:test'
import assert from 'node:assert/strict'
import { dayMs } from '../src/market/series.ts'
import { filingPricesCsv } from '../src/company/filingCsv.ts'
import { filingEvents } from '../src/company/filingPrices.ts'

const stamp = (i) => Date.UTC(2025, 0, 6) + i * dayMs
const dates = Array.from({ length: 34 }, (_, i) => ({ time: stamp(i), count: 200 }))
const bounds = { oldest: stamp(0), latest: stamp(33) }
const price = (i) => (i < 10 ? 100 : i === 10 ? 120 : i < 15 ? 60 : i < 30 ? 66 : 54)
const bars = dates.map(({ time }, i) => ({
  time,
  volume: 1000,
  close: price(i),
  reference: i === 11 ? 60 : price(i - 1),
}))
const filing = (i) => ({ time: stamp(i), receipt: String(20250102000100 + i) })
const read = (i, opts = {}) =>
  filingEvents(
    [filing(i)],
    opts.bars ?? bars,
    opts.records ?? dates,
    bounds,
    opts.basis ?? '첫날 종가',
  )[0]

test('공시 접수일별로 묶고 첫날 또는 직전 거래일의 종가로 1·5·20일 누적 등락을 구한다', () => {
  const other = { ...filing(10), receipt: '20250102009000' }
  const rows = filingEvents([filing(1), filing(10), other], bars, dates, bounds, '첫날 종가')
  assert.equal(rows.length, 2)
  assert.deepEqual(rows[0].filings, [filing(10), other])
  assert.deepEqual(
    rows[0].metrics.map((m) => Math.round(m.rate)),
    [0, 20, 0, 10, -10],
  )
  assert.deepEqual(rows[0].metrics[2].rebased, [{ time: stamp(11), base: 60, previous: 120 }])
  const prior = read(10, { basis: '직전 종가' })
  assert.deepEqual(
    prior.metrics.map((m) => Math.round(m.rate)),
    [0, 20, 20, 32, 8],
  )
  assert.equal(prior.days[0].offset, -5)
  assert.equal(prior.days.at(-1).offset, 20)
  assert.equal(prior.metrics[0].from.time, stamp(4))
  assert.equal(prior.metrics[0].through.time, stamp(9))
  assert.equal(prior.metrics[4].from.time, stamp(9))
  assert.equal(prior.metrics[4].through.time, stamp(30))
})
test('휴장일은 다음 거래일을 쓰되 평일 기록이 빠지면 첫날을 추정하지 않는다', () => {
  const omitted = [5, 6, 7].map(stamp)
  const rest = (rows) => rows.filter((r) => !omitted.includes(r.time))
  const options = { bars: rest(bars), records: rest(dates) }
  assert.match(read(5, options).metrics[1].issue, /거래일 미확인/)
  const row = read(5, { ...options, records: [...options.records, { time: stamp(7), count: 0 }] })
  assert.equal(row.time, stamp(5))
  assert.equal(row.first.time, stamp(8))
  assert.equal(row.metrics[1].from.time, stamp(4))
  assert.equal(row.metrics[1].through.time, stamp(8))
})
test('정지·거래일 누락·기준가 누락을 구분하고 지나간 날과 아직 오지 않은 구간을 분리한다', () => {
  const gap = bars.filter((r) => r.time !== stamp(11))
  const absent = read(10, { bars: gap })
  assert.equal(absent.first.time, stamp(10))
  assert.match(absent.metrics[2].issue, /거래 일봉 없음/)
  assert.equal(absent.metrics[3].rate, null)
  assert.equal(absent.days.find((d) => d.offset === 1).point.bar, undefined)
  const unknown = read(10, { bars: gap, records: dates.filter((r) => r.time !== stamp(11)) })
  assert.match(unknown.metrics[3].issue, /거래일 미확인/)
  assert.equal(unknown.days.at(-1).offset, 0)
  const noBase = read(10, { bars: bars.with(11, { ...bars[11], reference: undefined }) })
  assert.match(noBase.metrics[3].issue, /등락 기준가/)
  assert.match(read(34).metrics[1].issue, /접수 이후/)
  assert.match(read(-1).metrics[3].issue, /기간 이전/)
  assert.match(read(33).metrics[2].issue, /이후 시세 부족/)
  assert.match(read(0).metrics[1].issue, /이전 시세 부족/)
  assert.equal(read(0).metrics[2].rate, 0)
  assert.equal(read(0, { basis: '직전 종가' }).metrics[2].rate, null)
})

test('공시 시세 CSV는 접수일당 한 줄로 다섯 구간의 날짜와 양쪽 종가·기준가 변경·미산출 사유를 보존한다', () => {
  const rows = filingEvents(
    [{ ...filing(10), title: '=표본' }, filing(10), filing(33)],
    bars,
    dates,
    bounds,
    '직전 종가',
  )
  const lines = filingPricesCsv('005930', '실적', rows, '직전 종가', bounds.latest).split('\r\n')
  assert.equal(lines.length, 3)
  assert.equal(lines[0].split(',').length, 46)
  assert.equal(lines[1].split(',').length, 46)
  assert.equal(lines[2].split(',').length, 46)
  assert.match(lines[1], /이후 시세 부족/)
  assert.match(lines[2], /"005930","2025-01-16",2,"'=표본"/)
  assert.match(lines[2], /rcpNo=20250102000110/)
  assert.match(lines[2], /"직전 종가",0,20,20,32,8,/)
  assert.match(lines[2], /"2025-01-15",100,"2025-01-21",66,"2025-01-17 120→60"/)
})
