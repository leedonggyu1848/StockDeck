import test from 'node:test'
import assert from 'node:assert/strict'
import { listings, searchStocks, samsung } from '../src/market/catalog.ts'
import { aggregate, intervals } from '../src/market/series.ts'
import { getBars, sampleEnd } from '../src/market/mock.ts'
import { clock } from '../src/market/format.ts'

test('종목 검색은 초성, 코드, 한영 이름, 시장을 지원한다', () => {
  for (const term of ['ㅅㅅㅈㅈ', '005930', '삼성 전자', 'sAMsuNg'])
    assert.equal(searchStocks(term)[0], samsung)
  assert.equal(searchStocks('네이버')[0].code, '035420')
  assert.ok(searchStocks('kosdaq').length > 0)
  assert.equal(searchStocks('없는 종목').length, 0)
})

test('모든 차트가 회사정보와 종가 및 전일 종가를 공유한다', () => {
  for (const stock of listings) {
    const daily = getBars(stock)
    assert.equal(daily.at(-1).time, sampleEnd)
    assert.equal(daily.at(-2).close, stock.previous)
    for (const interval of intervals) {
      const bars = getBars(stock, interval)
      assert.equal(bars.at(-1).close, stock.price)
      assert.ok(
        bars.every(
          (b, i) =>
            b.low > 0 &&
            b.low <= Math.min(b.open, b.close) &&
            b.high >= Math.max(b.open, b.close) &&
            b.volume > 0 &&
            (!i || b.time > bars[i - 1].time),
        ),
      )
    }
    const intraday = getBars(stock, '5분')
    assert.deepEqual(aggregate(getBars(stock, '1분'), '5분'), intraday)
    assert.equal(clock(intraday[0].time), '09:00')
    assert.equal(clock(intraday.at(-1).time), '15:25')
    assert.deepEqual(aggregate(intraday, '일'), daily.slice(-40))
  }
})

import { annualResults, flows, flowTotal, fundamentals } from '../src/market/company.ts'

test('회사정보의 연간 값, 가격 범위, 수급 합계를 검증한다', () => {
  for (const stock of listings) {
    const latest = annualResults(stock).at(-1)
    assert.equal(latest.sales, stock.sales)
    assert.equal(latest.profit, stock.profit)
    const { low, high, volume } = fundamentals(stock)
    assert.ok(low <= stock.price && stock.price <= high)
    assert.equal(volume, getBars(stock).at(-1).volume)
    const total = flowTotal(flows(stock))
    assert.equal(total.foreign + total.institute + total.retail, 0)
  }
})

import {
  actions,
  marketBars,
  heikinAshi,
  alignHistory,
  dailyHistory,
  quarterReports,
} from '../src/market/history.ts'
test('수정과 원주가의 권리락, 월봉 집계, 하이킨아시 연속성', () => {
  const bars = getBars(samsung)
  const raw = marketBars(samsung, '일', false)
  const event = actions(samsung).find((x) => x.kind === 'split')
  const i = raw.findIndex((b) => b.time === event.time)
  assert.ok(raw[i - 1].close / raw[i].close > 1.8)
  assert.ok(bars[i - 1].close / bars[i].close < 1.2)
  assert.deepEqual(raw.at(-1), bars.at(-1))
  assert.deepEqual(aggregate(raw, '월'), marketBars(samsung, '월', false))
  assert.deepEqual(aggregate(marketBars(samsung, '5분', false), '일'), raw.slice(-40))
  assert.deepEqual(
    aggregate(marketBars(samsung, '1분', false), '5분'),
    marketBars(samsung, '5분', false),
  )
  const ha = heikinAshi(bars)
  assert.equal(ha[1].open, (ha[0].open + ha[0].close) / 2)
})
test('분봉에 당일 종가 수급과 미발표 실적이 섞이지 않는다', () => {
  const bars = getBars(samsung, '5분')
  const daily = dailyHistory(samsung)
  const aligned = alignHistory(daily, bars, '5분', true)
  assert.equal(aligned.at(-1).time, daily.at(-2).time)
  const reports = alignHistory(quarterReports(samsung), bars, '5분')
  assert.ok(reports.every((r, i) => !r || r.time <= bars[i].time))
})
