import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { spawn } from 'node:child_process'
import { mkdtemp, readFile, rm, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { request } from 'node:http'
import { once } from 'node:events'
import { bridge } from '../scripts/ai/bridge.mjs'
import { codexProvider } from '../scripts/ai/codex.mjs'
import { markdownStream } from '../scripts/ai/provider.mjs'

const input = {
  question: '첫 질문',
  session: null,
  context: { mode: 'live', code: '005930', name: '삼성전자', charts: [] },
}
async function start(t, auth = 'chatgpt', timeout = 5000) {
  const path = await mkdtemp(join(tmpdir(), 'stockdeck-test-'))
  const socketPath = join(path, 'ai.sock')
  const provider = codexProvider(path, () =>
    spawn(process.execPath, ['tests/fixtures/codex.mjs', auth], {
      stdio: ['pipe', 'pipe', 'inherit'],
    }),
  )
  let server
  async function restart(adapter = provider) {
    if (server)
      await new Promise((resolve) => {
        server.close(resolve)
      })
    server = await bridge(adapter, path, timeout)
    server.listen(socketPath)
    await once(server, 'listening')
  }
  await restart()
  t.after(async () => {
    server.closeAllConnections()
    await new Promise((resolve) => {
      server.close(resolve)
    })
    await rm(path, { recursive: true, force: true })
  })
  async function post(data, endpoint = '/turn', onQuery = () => {}) {
    const req = request({ socketPath, path: endpoint, method: 'POST', agent: false })
    req.end(JSON.stringify(data))
    const [res] = await once(req, 'response')
    let body = ''
    let called = false
    for await (const chunk of res.setEncoding('utf8')) {
      body += chunk
      if (!called && body.includes('"type":"query"') && body.includes('\n')) {
        called = true
        await onQuery(JSON.parse(body.split('\n')[0]))
      }
    }
    const events = body
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line))
    return {
      status: res.statusCode,
      events,
      last: events.at(-1),
      token: events.find((e) => e.type === 'session')?.session,
    }
  }
  return { path, post, restart }
}

test('응답의 마크다운만 스트리밍하고 불완전한 이스케이프를 기다린다', () => {
  const expected = '한글\n"분석" \\ 🙂'
  const chunks = []
  const feed = markdownStream((text) => chunks.push(text))
  const raw = JSON.stringify({ markdown: expected, blocks: [{ label: '숨김' }] })
  for (const c of raw.replace('한', '\\ud55c').split('')) feed(c)
  assert.equal(chunks.join(''), expected)
  markdownStream(() => assert.fail())('{"blocks":[{}]}')
})

test('세션 소유권·모드 격리, 재시작 후 복원과 삭제, 일회성 조회', async (t) => {
  const { post, restart, path } = await start(t)
  const first = await post(input)
  assert.equal(first.last.answer.markdown, '**삼성전자** 답변입니다.')
  assert.equal(
    first.events
      .filter((e) => e.type === 'delta')
      .map((e) => e.text)
      .join(''),
    first.last.answer.markdown,
  )
  assert.match(first.token, /^[a-f0-9]{64}$/)
  const file = join(path, first.token + '.json')
  const record = JSON.parse(await readFile(file, 'utf8'))
  assert.equal((await stat(file)).mode & 0o777, 0o600)
  assert.ok(!JSON.stringify(first).includes(record.thread))
  await restart()
  const next = { ...input, question: '조회', session: first.token }
  assert.equal((await post({ ...next, session: '1'.repeat(64) })).status, 404)
  assert.equal((await post({ ...next, context: { ...next.context, mode: 'demo' } })).status, 404)
  const second = await post(next, '/turn', async (event) => {
    assert.equal(event.query.kind, 'quote')
    assert.equal((await post(next)).status, 409)
    const result = { id: event.id, data: { price: 1234 } }
    assert.equal((await post(result, '/query')).status, 200)
    assert.equal((await post(result, '/query')).status, 400)
  })
  assert.match(second.last.answer.markdown, /1234/)
  assert.equal(second.token, first.token)
  assert.deepEqual(JSON.parse(await readFile(file, 'utf8')), record)
  assert.equal((await post({ session: first.token }, '/forget')).status, 200)
  assert.equal((await post(next)).status, 404)
})
test('미허용 응답·요청과 CLI 오류를 차단하고 제한 시간을 적용한다', async (t) => {
  const { post } = await start(t, 'chatgpt', 1000)
  assert.equal((await post({ ...input, cwd: '/tmp/' })).status, 400)
  const invalid = await post({ ...input, question: '허용 안 됨' })
  assert.equal(invalid.last.type, 'error')
  assert.ok(!invalid.token)
  const failure = await post({ ...input, question: '오류' })
  assert.equal(failure.last.type, 'error')
  assert.ok(!JSON.stringify(failure).includes('hidden'))
  assert.match((await post({ ...input, question: '중지' })).last.message, /시간/)
})
test('API 키로 로그인한 CLI는 사용자의 별도 설정 없이 호출하지 않는다', async (t) => {
  const { post } = await start(t, 'apiKey')
  assert.match((await post(input)).last.message, /codex login/)
  assert.match((await post({ provider: 'codex' }, '/models')).last.message, /codex login/)
})

test('Codex에서 보이는 텍스트 모델만 선택하고 같은 세션의 다음 질문에 다른 모델을 쓴다', async (t) => {
  const { post } = await start(t)
  const request = { provider: 'codex' }
  assert.equal((await post({ provider: 'openai' }, '/models')).status, 409)
  assert.equal((await post({ ...request, cwd: '/tmp' }, '/models')).status, 400)
  assert.deepEqual((await post(request, '/models')).last, [
    { id: 'test-light', name: 'Test Light', efforts: ['low'], isDefault: true },
    { id: 'test-pro', name: 'Test Pro', efforts: ['medium', 'high'] },
  ])
  const turn = { ...input, ...request, question: '모델 확인' }
  for (const model of ['test-hidden', 'test-image', 'other']) {
    const denied = await post({ ...turn, model })
    assert.match(denied.last.message, /선택한 모델/)
    assert.ok(!denied.token)
  }
  const first = await post({ ...turn, model: 'test-light' })
  assert.equal(first.last.answer.markdown, 'test-light')
  const next = await post({ ...turn, session: first.token, model: 'test-pro' })
  assert.equal(next.token, first.token)
  assert.equal(next.last.answer.markdown, 'test-pro')
  const strong = await post({
    ...turn,
    session: first.token,
    model: 'test-pro',
    effort: 'high',
    question: '강도 확인',
  })
  assert.equal(strong.token, first.token)
  assert.ok(strong.last.answer)
  const unsupported = await post({ ...turn, model: 'test-light', effort: 'high' })
  assert.match(unsupported.last.message, /추론 강도/)
  assert.equal((await post({ ...turn, model: 'test-pro', effort: 'invalid' })).status, 400)
  assert.equal((await post({ ...turn, effort: 'high' })).status, 400)
})

test('Codex로 보내는 JSON 규격은 64비트 정수 범위를 넘지 않는다', async () => {
  const { outputSchema } = await import('../scripts/ai/provider.mjs')
  JSON.stringify(outputSchema, (_, value) => {
    if (Number.isInteger(value)) assert.ok(Math.abs(value) < 2 ** 63)
    return value
  })
})

test('제공자 전환 시 대화 접근을 격리하고 회전하는 제공자 ID를 외부에 노출하지 않는다', async (t) => {
  const { post, restart, path } = await start(t)
  const first = await post(input)
  const adapter = {
    name: 'replaceable',
    async run({ input, thread }) {
      assert.deepEqual(Object.keys(input).sort(), ['context', 'question'])
      return { thread: thread ? thread + '-2' : 'private', answer: { markdown: 'ok', blocks: [] } }
    },
    async forget(thread) {
      assert.equal(thread, 'private-2')
    },
  }
  await restart(adapter)
  assert.equal((await post(input)).status, 409)
  const switched = { ...input, provider: adapter.name }
  assert.equal((await post({ ...switched, session: first.token })).status, 404)
  assert.equal((await post({ session: first.token }, '/forget')).status, 404)
  const { token } = await post(switched)
  const next = await post({ ...switched, session: token })
  assert.equal(next.token, token)
  assert.ok(!JSON.stringify(next).includes('private'))
  assert.equal((await stat(join(path, token + '.json'))).mode & 0o777, 0o600)
  assert.equal((await post({ session: token }, '/forget')).status, 200)
  await restart()
  assert.equal((await post({ ...input, session: first.token })).token, first.token)
})

test('자동 자료를 모델 입력에 넣고 중복된 모델 도구 호출에는 같은 번호로 답한다', async (t) => {
  const { post } = await start(t)
  const q = { kind: 'quote', subject: '', count: null, interval: null, until: null }
  const response = await post(
    { ...input, question: '자동 조회', prefetch: [q, q] },
    '/turn',
    async (event) => {
      assert.equal(event.auto, true)
      assert.equal(event.ref, 1)
      assert.deepEqual(event.query, q)
      assert.equal((await post({ id: event.id, data: { price: 1234 } }, '/query')).status, 200)
    },
  )
  assert.equal(response.events.filter((e) => e.type === 'query').length, 1)
  assert.match(response.last.answer.markdown, /"ref":1/)
  assert.match(response.last.answer.markdown, /1234/)
})
