import OpenAI from 'openai'
import { modelList } from '../../src/chat/protocol.ts'
import {
  ChatError,
  modelUnavailable,
  instructions,
  lookup,
  outputSchema,
  prompt,
  markdownStream,
} from './provider.mjs'

const tool = {
  type: 'function',
  name: lookup.name,
  description: lookup.description,
  parameters: lookup.inputSchema,
  strict: true,
}
const format = { type: 'json_schema', name: 'stockdeck', schema: outputSchema, strict: true }

// Retain only complete question/answer pairs. Never persist raw tool results or reasoning items.
function remember(previous, user, answer) {
  const pairs = [...previous, user, answer].slice(-24)
  while (pairs.length > 2 && JSON.stringify(pairs).length > 48000) pairs.splice(0, 2)
  return pairs
}

/** @returns {import('./provider.mjs').Provider<import('openai/resources/responses/responses').EasyInputMessage[]>} */
export function openaiProvider({ apiKey, model, models = '', fetch }) {
  if (!apiKey?.trim() || !model?.trim())
    throw Error('OpenAI API에는 호스트의 OPENAI_API_KEY와 STOCKDECK_AI_MODEL이 필요해요.')
  // Only the host can opt in to additional billable models.
  const allowed = new Set([
    model.trim(),
    ...models
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean),
  ])
  const choices = modelList.safeParse(
    Array.from(allowed, (id) => ({
      id,
      name: id,
      ...(id === model.trim() && { isDefault: true }),
    })),
  )
  if (!choices.success) throw Error('STOCKDECK_AI_MODEL과 STOCKDECK_AI_MODELS를 확인하세요.')
  const client = new OpenAI({
    apiKey: apiKey.trim(),
    adminAPIKey: null,
    baseURL: 'https://api.openai.com/v1',
    maxRetries: 0,
    logLevel: 'off',
    fetchOptions: { redirect: 'error' },
    fetch,
  })
  async function run({
    thread,
    input,
    signal,
    query,
    delta,
    effort,
    model: selected = model.trim(),
  }) {
    if (!allowed.has(selected)) throw new ChatError(modelUnavailable)
    const previous = thread ?? []
    const user = { role: 'user', content: prompt(input) }
    const messages = [...previous, user]
    for (let round = 0; round < 6; round++) {
      signal.throwIfAborted()
      const events = await client.responses.create(
        {
          model: selected,
          ...(effort && { reasoning: { effort } }),
          store: false,
          instructions,
          tools: [tool],
          input: messages,
          text: { format },
          stream: true,
          max_output_tokens: 8000,
        },
        { signal },
      )
      const feed = markdownStream(delta)
      let output
      for await (const event of events) {
        if (event.type === 'response.output_text.delta') feed(event.delta)
        if (event.type === 'response.completed') output = event.response.output
        if (['error', 'response.failed', 'response.incomplete'].includes(event.type))
          throw new ChatError('OpenAI API 응답을 완료하지 못했어요. 요청 범위를 줄여 주세요.')
      }
      signal.throwIfAborted()
      if (!output?.length) throw new ChatError('OpenAI API 응답이 중단됐어요.')
      const calls = output.filter((item) => item.type === 'function_call')
      if (calls.length) {
        messages.push(...output)
        for (const call of calls) {
          if (call.name !== tool.name) throw new ChatError('허용된 조회 도구만 사용할 수 있어요.')
          const data = await query(JSON.parse(call.arguments))
          messages.push({ type: 'function_call_output', call_id: call.call_id, output: data })
        }
        continue
      }
      const message = output.findLast((item) => item.type === 'message')
      const content = message?.content
        .filter((c) => c.type === 'output_text')
        .map((c) => c.text)
        .join('')
      if (!content) throw new ChatError('이 요청에 대한 답변을 받지 못했어요.')
      const assistant = {
        role: 'assistant',
        content,
        ...(message.phase && { phase: message.phase }),
      }
      // Automatic lookups are turn-local, just like subsequent function results.
      const retained = {
        role: 'user',
        content: prompt({ question: input.question, context: input.context }),
      }
      return { thread: remember(previous, retained, assistant), answer: JSON.parse(content) }
    }
    throw new ChatError('연속 조회 한도에 도달했어요. 요청을 나눠 주세요.')
  }
  return {
    name: 'openai',
    async models() {
      return choices.data
    },
    async run(turn) {
      try {
        return await run(turn)
      } catch (error) {
        if (error instanceof ChatError || turn.signal.aborted) throw error
        if (turn.effort && error.status === 400 && error.param?.startsWith('reasoning'))
          throw new ChatError('이 모델의 추론 강도를 기본으로 바꾸거나 다른 강도를 선택하세요.')
        if (error.status === 401) throw new ChatError('호스트의 OpenAI API 키를 확인하세요.')
        if (error.status === 429) throw new ChatError('OpenAI API의 요청 한도와 잔액을 확인하세요.')
        throw new ChatError('OpenAI API 연결과 설정한 모델의 지원 기능을 확인하세요.')
      }
    },
    // store:false. The bridge removes the private local transcript.
    async forget() {},
  }
}
