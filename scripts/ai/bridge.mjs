import { randomBytes } from 'node:crypto'
import { createServer } from 'node:http'
import { mkdir, readFile, unlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { answerSchema, querySchema, requestSchema, sessionSchema } from '../../src/chat/protocol.ts'
import { ChatError } from './provider.mjs'

const token = () => randomBytes(32).toString('hex')
function json(res, status, value) {
  res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' })
  res.end(JSON.stringify(value))
}

async function read(req) {
  const chunks = []
  let size = 0
  for await (const chunk of req) {
    size += chunk.length
    if (size > 65536) return null
    chunks.push(chunk)
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString())
  } catch {
    return null
  }
}

// The mounted directory contains the socket only. Provider IDs stay in the host's private state.
export async function bridge(provider, directory, timeoutMs = 180000) {
  await mkdir(directory, { mode: 0o700, recursive: true })
  const active = new Set()
  const pending = new Map()

  async function handle(req, res) {
    if (req.method === 'GET' && req.url === '/health')
      return json(res, 200, { provider: provider.name })
    const invalid = () => json(res, 400, { message: '잘못된 AI 요청이에요.' })
    if (req.method !== 'POST') return invalid()
    const body = await read(req)
    if (req.url === '/query') {
      const waiting = pending.get(body?.id)
      if (!waiting || !Object.hasOwn(body, 'data')) return invalid()
      pending.delete(body.id)
      waiting(JSON.stringify(body.data))
      return json(res, 200, { ok: true })
    }
    const forget = req.url === '/forget'
    const input = forget ? sessionSchema.safeParse(body?.session) : requestSchema.safeParse(body)
    if ((!forget && req.url !== '/turn') || !input.success) return invalid()
    const session = body.session ?? token()
    if (active.has(session) || active.size >= 3)
      return json(res, 409, { message: '이미 응답을 생성하고 있어요. 잠시 후 다시 시도하세요.' })
    active.add(session)
    const path = join(directory, session + '.json')
    const controller = new AbortController()
    const { signal } = controller
    const timer = setTimeout(() => controller.abort(), timeoutMs)
    res.on('close', () => controller.abort())
    const send = (event) => res.write(JSON.stringify(event) + '\n')
    let queries = 0
    async function query(raw) {
      signal.throwIfAborted()
      if (++queries > 16) throw new ChatError('한 번에 조회할 수 있는 항목을 초과했어요.')
      const query = querySchema.parse(raw)
      const id = token()
      return new Promise((resolve, reject) => {
        const cancel = () => {
          pending.delete(id)
          reject(new Error('cancelled'))
        }
        signal.addEventListener('abort', cancel, { once: true })
        pending.set(id, (data) => {
          signal.removeEventListener('abort', cancel)
          resolve(data)
        })
        send({ type: 'query', id, query })
      })
    }
    try {
      let thread = null
      if (body.session) {
        const stored = await readFile(path, 'utf8')
          .then(JSON.parse)
          .catch(() => null)
        if (
          !stored ||
          stored.provider !== provider.name ||
          (!forget && stored.mode !== input.data.context.mode)
        )
          return json(res, 404, { message: '연결된 대화가 없어요. 새 대화를 시작하세요.' })
        thread = stored.thread
      }
      if (forget) {
        await provider.forget(thread, signal)
        await unlink(path)
        return json(res, 200, { ok: true })
      }
      res.writeHead(200, { 'content-type': 'application/x-ndjson', 'cache-control': 'no-store' })
      res.flushHeaders()
      const response = await provider.run({
        thread,
        input: input.data,
        signal,
        query,
        delta: (text) => send({ type: 'delta', text }),
      })
      signal.throwIfAborted()
      const parsed = answerSchema.safeParse(response.answer)
      if (!parsed.success || JSON.stringify(parsed.data).length > 64000)
        throw new ChatError('표 또는 동작을 검증할 수 없어요. 요청을 더 작게 나눠 주세요.')
      const record = {
        provider: provider.name,
        thread: response.thread,
        mode: input.data.context.mode,
      }
      if (thread !== response.thread)
        await writeFile(path, JSON.stringify(record), { mode: 0o600, flag: thread ? 'w' : 'wx' })
      send({ type: 'session', session })
      send({ type: 'answer', answer: parsed.data })
      res.end()
    } catch (error) {
      const message = signal.aborted
        ? 'AI 응답 시간이 초과됐어요.'
        : error instanceof ChatError
          ? error.message
          : 'AI 연결을 확인하세요.'
      if (!res.destroyed) {
        if (!res.headersSent) json(res, 502, { message })
        else {
          send({ type: 'error', message })
          res.end()
        }
      }
    } finally {
      clearTimeout(timer)
      controller.abort()
      active.delete(session)
    }
  }
  return createServer({ requestTimeout: 10000 }, (req, res) => {
    handle(req, res).catch(() => res.destroy())
  })
}
