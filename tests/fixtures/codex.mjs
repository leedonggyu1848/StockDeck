// A JSON-RPC peer, not a model. No network, credentials, or actual Codex invocation.
import { createInterface } from 'node:readline'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'

let threadId, question, context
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
    case 'thread/start':
    case 'thread/resume': {
      assert.equal(params.sandbox, 'read-only')
      assert.equal(params.approvalPolicy, 'never')
      if (method === 'thread/start') {
        assert.deepEqual(params.environments, [])
        assert.equal(params.dynamicTools[0].name, 'stockdeck_query')
        assert.equal(params.dynamicTools.length, 1)
      }
      threadId = params.threadId ?? randomUUID()
      assert.match(threadId, /^[a-f\d-]{36}$/)
      response(id, {
        thread: { id: threadId },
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
      assert.ok(params.outputSchema.properties.blocks)
      response(id, { turn: { id: turnId } })
      const data = JSON.parse(params.input[0].text)
      question = data.question
      context = data.stockdeck
      if (question === '중지') break
      if (question === '오류') send({ id, error: { message: 'hidden upstream error' } })
      else if (question === '조회') query('quote')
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
