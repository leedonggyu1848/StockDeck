import test from 'node:test'
import assert from 'node:assert/strict'
import { samsung } from '../src/market/catalog.ts'
import { backtest, strategies } from '../src/chart/analysis/backtest.ts'
import { applyReply } from '../src/chat/model.ts'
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

test('늦게 도착한 이전 답변은 무시하고 초안과 진행 중인 대화를 분리한다', () => {
  const state = {
    kind: 'chat',
    stock: samsung,
    draft: '작성 중',
    questions: [{ stock: samsung, text: '처음', pending: 'one' }],
  }
  const result = { type: 'done', session: '0'.repeat(64), answer: { markdown: '답변', blocks: [] } }
  assert.equal(applyReply(state, { request: 'two', result }), state)
  const next = applyReply(state, { request: 'one', result })
  assert.equal(next.questions[0].pending, undefined)
  assert.equal(next.questions[0].answer.markdown, '답변')
  assert.equal(next.draft, '작성 중')
  const failed = { request: 'one', result: { type: 'failed', message: '중단' } }
  assert.equal(applyReply(state, failed).draft, '작성 중')
  assert.equal(applyReply({ ...state, draft: '' }, failed).draft, '처음')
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

test('이동 중인 탭으로 응답을 전달하고 복제 시 별도 세션을 시작한다', async () => {
  const { initialWorkspace, reduceWorkspace } = await import('../src/workspace/state.ts')
  const { serialize, deserialize } = await import('../src/workspace/storage.ts')
  let state = initialWorkspace()
  const panel = state.panels['tab-chat']
  panel.questions = [{ stock: samsung, text: '첫 질문', pending: 'one' }]
  const restored = deserialize(serialize(state))
  assert.match(restored.panels['tab-chat'].questions[0].error, /중단/)
  state = reduceWorkspace(state, {
    type: 'move',
    id: 'tab-chat',
    anchor: 'tab-chart',
    where: 'center',
  })
  const result = {
    type: 'done',
    session: '5'.repeat(64),
    answer: { markdown: '답변', blocks: [{ type: 'stock', code: '005930' }] },
  }
  state = reduceWorkspace(state, { type: 'reply', id: 'tab-chat', request: 'one', result })
  const chat = state.panels['tab-chat']
  state = reduceWorkspace(state, { type: 'open', id: 'tab-more', anchor: 'tab-chat', panel: chat })
  const { panels } = deserialize(serialize(state))
  assert.equal(panels['tab-chat'].session, result.session)
  assert.deepEqual(panels['tab-chat'].questions[0].answer, result.answer)
  assert.equal(panels['tab-more'].session, undefined)
  assert.equal(panels['tab-more'].questions.length, 0)
})
