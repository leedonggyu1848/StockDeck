import test from 'node:test'
import assert from 'node:assert/strict'
import { samsung } from '../src/market/catalog.ts'
import { backtest, strategies } from '../src/chart/analysis/backtest.ts'
import { reply } from '../src/chat/reply.ts'
import { dayMs } from '../src/market/series.ts'

test('RSI 신호 다음 봉의 시가로 거래하고 마지막 종가로 평가한다', () => {
  const bars = Array.from({ length: 16 }, (_, i) => ({
    time: Date.UTC(2025, 0, 1) + i * dayMs,
    open: 100 - i,
    close: 99 - i,
  }))
  bars[15] = { ...bars[15], open: 80, close: 100 }
  const result = backtest(bars, [0, bars.length - 1], strategies.RSI)
  assert.deepEqual(result.fills, [{ time: bars[15].time, price: 80, side: 'buy' }])
  assert.equal(result.active.profit, 25)
  assert.equal(result.hold.profit, 0)
  assert.equal(result.active.drawdown, 0)
  assert.ok(result.hold.drawdown < 0)
  assert.deepEqual(
    result.active.curve.slice(0, -1),
    backtest(bars, [0, bars.length - 2], strategies.RSI).active.curve,
  )
})

test('AI 연결 전에는 메시지를 해석하지 않고 고정 답변을 돌려준다', async () => {
  assert.equal(await reply(), 'hello world')
})

test('저장된 채팅의 질문과 종목을 복원한다', async () => {
  const { restoreChat } = await import('../src/chat/model.ts')
  const chat = restoreChat(
    { draft: '초안', questions: [{ stock: '005930', text: '테스트' }] },
    samsung,
  )
  assert.equal(chat.questions[0].stock, samsung)
  assert.equal(chat.draft, '초안')
})
