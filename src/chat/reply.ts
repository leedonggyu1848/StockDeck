import { isRecord } from '../validation.ts'
import { api } from '../market/api.ts'
import {
  maxQueries,
  modelList,
  modelsRequest,
  requestSchema,
  streamSchema,
  type ChatRequest,
  type Query,
  type StreamEvent,
} from './protocol.ts'

const headers = { 'Content-Type': 'application/json', 'X-StockDeck-AI': '1' }

export async function providerName(signal: AbortSignal) {
  const result = await api<unknown>('chat/status', {
    signal: AbortSignal.any([signal, AbortSignal.timeout(3000)]),
  })
  if (isRecord(result) && result.provider === null) return null
  return modelsRequest.parse(result).provider
}

export function forget(session: string) {
  return api('chat/forget', { method: 'POST', headers, body: JSON.stringify({ session }) })
}

export async function listModels(provider: string, signal: AbortSignal) {
  const data = await api('chat/models', {
    method: 'POST',
    headers,
    body: JSON.stringify({ provider }),
    signal: AbortSignal.any([signal, AbortSignal.timeout(12000)]),
  })
  const models = modelList.safeParse(data)
  if (!models.success || !models.data.length) throw Error('선택할 수 있는 모델이 없어요.')
  return models.data
}

async function* events(body: ReadableStream<Uint8Array>) {
  const decoder = new TextDecoder('utf-8', { fatal: true })
  const reader = body.getReader()
  let pending = ''
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      pending += decoder.decode(value, { stream: true })
      let index
      while ((index = pending.indexOf('\n')) >= 0) {
        const line = pending.slice(0, index)
        pending = pending.slice(index + 1)
        if (line) yield streamSchema.parse(JSON.parse(line))
      }
      if (pending.length > 260000) throw Error('답변이 너무 길어요.')
    }
  } finally {
    await reader.cancel().catch(() => {})
  }
}

type Lookup = (request: Query, signal: AbortSignal) => Promise<unknown>
type Progress =
  | Extract<StreamEvent, { type: 'delta' }>
  | { type: 'query'; query: Query; data: unknown; ref: number; auto: boolean }
export async function reply(
  input: ChatRequest,
  query: Lookup,
  progress: (event: Progress) => void,
  abort: AbortSignal,
) {
  const cancel = new AbortController()
  const signal = AbortSignal.any([abort, cancel.signal, AbortSignal.timeout(195000)])
  const valid = requestSchema.safeParse(input)
  if (!valid.success) throw Error('질문은 1~4,000자로 입력하세요. 선택한 종목과 차트를 확인하세요.')
  const response = await fetch('/api/v1/chat', {
    signal,
    method: 'POST',
    headers,
    body: JSON.stringify(valid.data),
  })
  if (
    !response.ok ||
    !response.body ||
    !response.headers.get('content-type')?.includes('application/x-ndjson')
  ) {
    const data: unknown = await response.json().catch(() => null)
    throw Error(
      isRecord(data) && typeof data.message === 'string'
        ? data.message
        : '호스트에서 npm run ai를 실행하고 StockDeck 서버에 연결하세요.',
    )
  }
  let session: string | undefined
  const tasks: Promise<void>[] = []
  async function answerQuery(event: Extract<StreamEvent, { type: 'query' }>, ref: number) {
    const lookupSignal = event.auto ? AbortSignal.any([signal, AbortSignal.timeout(15000)]) : signal
    const data = await query(event.query, lookupSignal).catch((error) => ({
      error: lookupSignal.aborted
        ? '자동 조회 시간 초과'
        : error instanceof Error && error.name === 'Error'
          ? error.message.slice(0, 300)
          : '조회 실패',
    }))
    signal.throwIfAborted()
    const payload = JSON.stringify({ id: event.id, data }, (_, v: unknown) =>
      typeof v === 'number' && !Number.isInteger(v) ? Number(v.toFixed(5)) : v,
    )
    const overflow = new TextEncoder().encode(payload).length >= 65000
    const result = overflow ? { error: '조회 범위를 줄이세요.' } : data
    const body = overflow ? JSON.stringify({ id: event.id, data: result }) : payload
    await api('chat/query', { method: 'POST', headers, signal, body })
    signal.throwIfAborted()
    progress({ type: 'query', query: event.query, data: result, ref, auto: !!event.auto })
  }
  try {
    for await (const event of events(response.body)) {
      switch (event.type) {
        case 'delta':
          progress(event)
          break
        case 'query': {
          if (tasks.length >= maxQueries) throw Error('조회 한도를 초과했어요.')
          // The bridge batches independent reads. A failed POST must also stop the stream.
          tasks.push(
            answerQuery(event, event.ref ?? tasks.length + 1).catch((error) => cancel.abort(error)),
          )
          break
        }
        case 'session':
          session = event.session
          break
        case 'answer':
          if (!session) throw Error('대화 정보를 받지 못했어요.')
          await Promise.all(tasks)
          signal.throwIfAborted()
          return { session, answer: event.answer }
        case 'error':
          throw Error(event.message)
      }
    }
    throw Error('답변을 받는 중 연결이 끊겼어요.')
  } finally {
    cancel.abort()
  }
}
