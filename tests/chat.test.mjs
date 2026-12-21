import test from 'node:test'
import assert from 'node:assert/strict'
import { samsung } from '../src/market/catalog.ts'
import { simulate } from '../src/chat/simulation.ts'
import { reply, mentionedStock } from '../src/chat/reply.ts'
import { dayMs } from '../src/market/series.ts'

test('RSI 신호 다음 봉의 시가로 거래하고 마지막 종가로 평가한다', () => {
  const bars = Array.from({ length: 16 }, (_, i) => ({
    time: Date.UTC(2025, 0, 1) + i * dayMs,
    open: 100 - i,
    close: 99 - i,
  }))
  bars[15] = { ...bars[15], open: 80, close: 100 }
  const result = simulate(bars, 'RSI', 1)
  assert.deepEqual(result.fills, [{ time: bars[15].time, price: 80, side: 'buy' }])
  assert.equal(result.active.profit, 25)
  assert.equal(result.hold.profit, 0)
  assert.equal(result.active.drawdown, 0)
  assert.ok(result.hold.drawdown < 0)
  assert.deepEqual(
    result.active.curve.slice(0, -1),
    simulate(bars.slice(0, -1), 'RSI', 1).active.curve,
  )
})

test('명시한 종목과 기간으로 모의 응답을 계산한다', () => {
  assert.equal(mentionedStock('에코프로비엠의 수급', samsung).code, '247540')
  assert.equal(mentionedStock('네이버 재무', samsung).code, '035420')
  assert.equal(mentionedStock('000660 주가', samsung).code, '000660')
  assert.equal(mentionedStock('시세 요약', samsung), samsung)
  assert.equal(reply({ stock: samsung, text: '알 수 없는 질문' }).kind, 'help')
  const result = reply({ stock: samsung, text: '이평선 백테스트 2년' })
  assert.equal(result.report.years, 2)
  assert.equal(result.report.strategy, '이동평균')
  assert.ok(result.report.fills.length > 0)
})

test('백테스트 붙여쓰기와 띄어쓰기를 모두 인식한다', () => {
  for (const text of ['백테스트', '백 테스트'])
    assert.equal(reply({ stock: samsung, text }).kind, 'simulation')
})

test('주가 분석과 재무 분석을 구분하고 지원하지 않는 전략에는 다른 결과를 채우지 않는다', () => {
  const respond = (text) => reply({ text, stock: samsung })
  assert.equal(
    mentionedStock('Samsung Electronics 분석', mentionedStock('NAVER', samsung)).code,
    '005930',
  )
  assert.equal(respond('주가 분석').link, 'chart')
  assert.equal(respond('재무 분석').link, 'company')
  assert.equal(respond('10년 RSI 전략').kind, 'help')
  assert.equal(respond('MACD 전략 백테스트').kind, 'help')
})
