import { test } from 'node:test'
import assert from 'node:assert/strict'
import { openaiProvider } from '../scripts/ai/openai.mjs'
import { selectProvider } from '../scripts/ai/select.mjs'
import { ChatError, instructions, lookup, outputSchema } from '../scripts/ai/provider.mjs'

const env = { STOCKDECK_AI_MODEL: 'test-model', OPENAI_API_KEY: 'not-a-secret' }
const key = { model: env.STOCKDECK_AI_MODEL, apiKey: env.OPENAI_API_KEY }
const input = {
  question: '예시로 시세를 보여 줘',
  context: { mode: 'demo', code: '005930', name: '삼성전자', charts: [] },
}
const turn = {
  thread: null,
  input,
  signal: new AbortController().signal,
  query: () => assert.fail(),
  delta: () => {},
}

function stream(events) {
  return new Response(events.map((e) => 'data: ' + JSON.stringify(e) + '\n\n').join(''), {
    headers: { 'content-type': 'text/event-stream' },
  })
}
const complete = (...output) => ({ type: 'response.completed', response: { output } })
const answer = { markdown: '예시 **123원**', blocks: [{ type: 'stock', code: '005930' }] }
const text = JSON.stringify(answer)
const final = () =>
  stream([
    ...[text.slice(0, 15), text.slice(15)].map((delta) => ({
      type: 'response.output_text.delta',
      delta,
    })),
    complete({
      type: 'message',
      role: 'assistant',
      phase: 'final_answer',
      content: [{ type: 'output_text', text }],
    }),
  ])

test('명시적으로 호스트에서 키·모델과 제공자를 모두 설정한 경우에만 API를 선택한다', async () => {
  assert.equal((await selectProvider('.', env)).name, 'codex')
  const optIn = { ...env, STOCKDECK_AI_PROVIDER: 'openai' }
  assert.equal((await selectProvider('.', optIn)).name, 'openai')
  await assert.rejects(selectProvider('.', { ...optIn, OPENAI_API_KEY: '' }), /OPENAI_API_KEY/)
  await assert.rejects(
    selectProvider('.', { ...optIn, STOCKDECK_AI_MODEL: '' }),
    /STOCKDECK_AI_MODEL/,
  )
  await assert.rejects(
    selectProvider('.', { STOCKDECK_AI_PROVIDER: 'wrong' }),
    /STOCKDECK_AI_PROVIDER/,
  )
})
test('유료 API는 호스트 기본 모델과 허용한 추가 모델만 표시하고 사용한다', async () => {
  const configured = await selectProvider('.', {
    ...env,
    STOCKDECK_AI_PROVIDER: 'openai',
    STOCKDECK_AI_MODELS: ' test-pro, test-model ,test-pro,',
  })
  assert.deepEqual(await configured.models(), [
    { id: 'test-model', name: 'test-model', isDefault: true },
    { id: 'test-pro', name: 'test-pro' },
  ])
  assert.throws(() => openaiProvider({ ...key, models: 'not valid' }), /STOCKDECK_AI_MODELS/)
  const calls = []
  const provider = openaiProvider({
    ...key,
    models: 'test-pro',
    async fetch(url, init) {
      const { model, reasoning } = JSON.parse(init.body)
      calls.push([model, reasoning])
      return final()
    },
  })
  const first = await provider.run({ ...turn, model: 'test-pro', effort: 'high' })
  await assert.rejects(provider.run({ ...turn, model: 'not-allowed' }), /선택한 모델/)
  await provider.run({ ...turn, thread: first.thread })
  assert.deepEqual(calls, [
    ['test-pro', { effort: 'high' }],
    ['test-model', undefined],
  ])
})
test('Responses SDK 모의 스트림에서 프로젝트 조회 후 답변하고 필요한 대화만 로컬에 보관한다', async () => {
  const query = { kind: 'quote', subject: '', count: null, interval: null, until: null }
  const asks = []
  const provider = openaiProvider({
    ...key,
    async fetch(url, init) {
      asks.push({ url: String(url), request: JSON.parse(init.body), headers: init.headers })
      if (asks.length === 1)
        return stream([
          complete(
            { type: 'reasoning', encrypted_content: 'private-data' },
            {
              type: 'function_call',
              call_id: 'call1',
              name: lookup.name,
              arguments: JSON.stringify(query),
            },
          ),
        ])
      return final()
    },
  })
  const chunks = []
  const result = await provider.run({
    ...turn,
    input: { ...input, evidence: [{ ref: 1, query, data: { close: 123, raw: 'private-data' } }] },
    async query(request) {
      assert.deepEqual(request, query)
      return '{"close":123,"unused":"private-data"}'
    },
    delta: (text) => chunks.push(text),
  })
  assert.deepEqual(result.answer, answer)
  assert.equal(chunks.join(''), answer.markdown)
  assert.equal(asks.length, 2)
  const { url, headers, request } = asks[0]
  assert.equal(url, 'https://api.openai.com/v1/responses')
  assert.equal(new Headers(headers).get('authorization'), 'Bearer ' + key.apiKey)
  assert.equal(request.model, key.model)
  assert.equal(request.store, false)
  assert.equal(request.stream, true)
  assert.equal(JSON.parse(request.input.at(-1).content).evidence[0].data.close, 123)
  assert.equal(JSON.parse(result.thread[0].content).evidence, undefined)
  assert.deepEqual(request.tools[0].parameters, lookup.inputSchema)
  assert.deepEqual(request.text.format.schema, outputSchema)
  assert.equal(request.text.format.strict, true)
  assert.equal(asks[1].request.input.at(-1).call_id, 'call1')
  assert.equal(asks[1].request.input.at(-1).type, 'function_call_output')
  assert.equal(result.thread.length, 2)
  assert.ok(!JSON.stringify(result).includes('private-data'))
  assert.ok(!JSON.stringify(result).includes(key.apiKey))
  await provider.run({ ...turn, thread: result.thread, input: { ...input, question: '계속' } })
  assert.deepEqual(asks[2].request.input.slice(0, 2), result.thread)
  assert.equal(JSON.parse(asks[2].request.input.at(-1).content).question, '계속')
  await provider.forget(result.thread, turn.signal)
  assert.equal(asks.length, 3)
  for (const call of asks) assert.equal(call.request.instructions, instructions)
})
test('API 취소·실패·미완료 응답을 재시도하지 않고 인증 정보나 제공자의 응답 원문을 숨긴다', async () => {
  let calls = 0
  const provider = openaiProvider({
    ...key,
    async fetch() {
      calls++
      return calls === 1
        ? new Response('private data', { status: 429 })
        : stream([{ type: 'response.incomplete', response: { detail: 'private data' } }])
    },
  })
  await assert.rejects(provider.run({ ...turn, signal: AbortSignal.abort() }), {
    name: 'AbortError',
  })
  assert.equal(calls, 0)
  for (const pattern of [/한도/, /완료/])
    await assert.rejects(
      provider.run(turn),
      (e) => e instanceof ChatError && pattern.test(e.message) && !e.message.includes('private'),
    )
  assert.equal(calls, 2)
})
