import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFile, spawn } from 'node:child_process'
import { once } from 'node:events'
import { promisify } from 'node:util'
import { mkdtemp, writeFile, rm, stat, mkdir } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import { postgres } from '../scripts/postgres.mjs'

const run = promisify(execFile)
const name = 'stockdeck-ai-test-' + process.pid
const docker = async (...args) => (await run('docker', args, { timeout: 30000 })).stdout.trim()
const api = async (path, data) =>
  docker(
    'exec',
    name,
    'curl',
    '-fsS',
    '--max-time',
    '8',
    ...(data
      ? [
          '-H',
          'Content-Type: application/json',
          '-H',
          'X-StockDeck-AI: 1',
          '-d',
          JSON.stringify(data),
        ]
      : []),
    'http://127.0.0.1:4173/api/v1/chat' + path,
  )

test(
  'Docker의 Rust 앱에서 호스트 CLI를 재연결하고 동일한 대화를 이어간다',
  { skip: process.platform !== 'linux' },
  async (t) => {
    const dir = await mkdtemp('/tmp/stockdeck-docker-')
    const sockets = join(dir, '.stockdeck-ai')
    await mkdir(sockets)
    t.after(() => rm(dir, { recursive: true, force: true }))
    const pg = await postgres(true)
    t.after(() => pg.close())
    const uid = process.getuid(),
      gid = process.getgid()
    await docker(
      'run',
      '--rm',
      '-d',
      '--network',
      'none',
      '--name',
      name,
      '--user',
      uid + ':' + gid,
      '--tmpfs',
      '/app/data:uid=' + uid + ',gid=' + gid,
      '-v',
      pg.socket + ':/run/pg:ro',
      '-v',
      sockets + ':/run/stockdeck-ai:ro',
      '-e',
      'STOCKDECK_DATABASE_URL=host=/run/pg user=stockdeck dbname=stockdeck',
      '-e',
      'STOCKDECK_AI_SOCKET=/run/stockdeck-ai/chat.sock',
      'stockdeck-app:ai-verify',
    )
    t.after(() => docker('rm', '-f', name))
    for (let i = 0; i < 40; i++) {
      if (await api('/status').catch(() => false)) break
      await wait(100)
    }
    assert.deepEqual(JSON.parse(await api('/status')), { provider: null })
    const fake = join(dir, 'codex')
    const peer = resolve('tests/fixtures/codex.mjs')
    await writeFile(
      fake,
      '#!/usr/bin/env node\nprocess.argv.length=2; import(' + JSON.stringify(peer) + ')\n',
      { mode: 0o700 },
    )
    let host
    async function start() {
      host = spawn(process.execPath, [resolve('scripts/ai/start.mjs')], {
        cwd: dir,
        env: { HOME: dir, PATH: dir + ':' + process.env.PATH },
        stdio: ['ignore', 'pipe', 'inherit'],
      })
      await Promise.race([
        once(host.stdout, 'data'),
        once(host, 'exit').then(() => {
          throw Error('연결 프로그램 실행 실패')
        }),
      ])
      assert.equal((await stat(sockets)).mode & 0o777, 0o700)
      const socket = await stat(join(sockets, 'chat.sock'))
      assert.equal(socket.mode & 0o777, 0o600)
      assert.equal(JSON.parse(await api('/status')).provider, 'codex')
    }
    async function stop() {
      if (host?.exitCode === null && host?.signalCode === null) {
        const done = once(host, 'exit')
        host.kill('SIGTERM')
        await done
      }
    }
    t.after(stop)
    await start()
    assert.deepEqual(JSON.parse(await api('/models', { provider: 'codex' })), [
      { id: 'test-light', name: 'Test Light', efforts: ['low'], isDefault: true },
      { id: 'test-pro', name: 'Test Pro', efforts: ['medium', 'high'] },
    ])
    const data = {
      question: '테스트',
      model: 'test-light',
      session: null,
      context: { mode: 'demo', code: '005930', name: '삼성전자', charts: [] },
    }
    const turn = async (input) => (await api('', input)).split('\n').map((line) => JSON.parse(line))
    const first = await turn(data)
    assert.equal(first.at(-1).type, 'answer', JSON.stringify(first))
    const session = first.find((e) => e.type === 'session').session
    await stop()
    assert.equal(JSON.parse(await api('/status')).provider, null)
    await start()
    const second = await turn({ ...data, session, model: 'test-pro', question: '다음' })
    assert.match(second.at(-1).answer.markdown, /이어서/)
    assert.equal(second.find((e) => e.type === 'session').session, session)
    const third = await turn({
      ...data,
      session,
      model: 'test-pro',
      effort: 'high',
      question: '강도 확인',
    })
    assert.equal(third.at(-1).type, 'answer', JSON.stringify(third))
    assert.equal(JSON.parse(await api('/forget', { session })).ok, true)
  },
)
