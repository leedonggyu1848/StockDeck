// A JSON-RPC peer, not a model. No network, credentials, or actual Codex invocation.
import { createInterface } from 'node:readline'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { instructions } from '../../scripts/ai/instructions.mjs'

let threadId, question, context, model
const turnId = randomUUID()
const send = (event) => console.log(JSON.stringify(event))
const response = (id, result) => send({ id, result })
const event = (method, params) => send({ method, params: { threadId, turnId, ...params } })
const query = (kind, subject = '') =>
  send({
    id: 'lookup',
    method: 'item/tool/call',
    params: {
      threadId,
      turnId,
      tool: 'stockdeck_query',
      arguments: { kind, subject, count: null, interval: null, until: null },
    },
  })
function answer(markdown, blocks = []) {
  const text = JSON.stringify({ markdown, blocks })
  for (const delta of [text.slice(0, 18), text.slice(18)])
    event('item/agentMessage/delta', { itemId: 'item', delta })
  event('item/completed', { item: { type: 'agentMessage', phase: 'final_answer', text } })
  event('turn/completed', { turn: { id: turnId, status: 'completed' } })
}
for await (const line of createInterface({ input: process.stdin })) {
  const { id, method, params, result } = JSON.parse(line)
  switch (method) {
    case 'initialize':
      response(id, {})
      break
    case 'initialized':
      break
    case 'account/read':
      response(id, { account: { type: process.argv[2] ?? 'chatgpt' } })
      break
    case 'model/list':
      assert.equal(params.includeHidden, false)
      assert.equal(params.modelProvider, 'openai')
      response(
        id,
        params.cursor === 'more'
          ? {
              data: [
                {
                  model: 'test-pro',
                  displayName: 'Test Pro',
                  supportedReasoningEfforts: [
                    { reasoningEffort: 'medium' },
                    { reasoningEffort: 'high' },
                    { reasoningEffort: 'unknown' },
                  ],
                  defaultReasoningEffort: 'medium',
                },
              ],
              nextCursor: null,
            }
          : {
              data: [
                {
                  model: 'test-light',
                  displayName: 'Test Light',
                  isDefault: true,
                  supportedReasoningEfforts: [{ reasoningEffort: 'low' }],
                  description: 'private metadata',
                },
                { model: 'test-hidden', hidden: true },
                { model: 'test-image', inputModalities: ['image'] },
              ],
              nextCursor: 'more',
            },
      )
      break
    case 'thread/start':
    case 'thread/resume': {
      assert.equal(params.baseInstructions, instructions)
      assert.equal(params.sandbox, 'read-only')
      assert.equal(params.approvalPolicy, 'never')
      if (method === 'thread/start') {
        assert.deepEqual(params.environments, [])
        assert.equal(params.dynamicTools[0].name, 'stockdeck_query')
        assert.equal(params.dynamicTools.length, 1)
      }
      threadId = params.threadId ?? randomUUID()
      model = params.model
      assert.match(threadId, /^[a-f\d-]{36}$/)
      response(id, {
        thread: { id: threadId },
        model: model ?? 'test-light',
        modelProvider: 'openai',
        approvalPolicy: 'never',
        sandbox: { type: 'readOnly', networkAccess: false },
      })
      break
    }
    case 'thread/delete':
      assert.ok(params.threadId)
      response(id, {})
      break
    case 'turn/start': {
      assert.deepEqual(params.environments, [])
      assert.equal(params.threadId, threadId)
      assert.equal(params.model, model)
      assert.ok(params.outputSchema.properties.blocks)
      response(id, { turn: { id: turnId } })
      const data = JSON.parse(params.input[0].text)
      assert.equal(data.model, undefined)
      assert.equal(data.effort, undefined)
      question = data.question
      assert.equal(
        params.effort,
        question === '강도 확인' ? 'high' : model === 'test-pro' ? 'medium' : 'low',
      )
      context = data.stockdeck
      if (question === '중지') break
      if (question === '오류') send({ id, error: { message: 'hidden upstream error' } })
      else if (question === '자동 조회') {
        assert.equal(data.evidence.length, 1)
        assert.equal(data.evidence[0].ref, 1)
        assert.equal(data.evidence[0].data.price, 1234)
        query('quote')
      } else if (question === '조회') query('quote')
      else if (question === '모델 확인') answer(model ?? '자동')
      else if (question === '허용 안 됨') answer('거부', [{ type: 'shell' }])
      else
        answer('**' + context.name + '** ' + (question === '다음' ? '이어서' : '답변') + '입니다.')
      break
    }
    default: {
      assert.equal(id, 'lookup')
      assert.equal(result.success, true)
      const data = JSON.parse(result.contentItems[0].text)
      answer('조회 결과 ' + JSON.stringify(data))
    }
  }
}
