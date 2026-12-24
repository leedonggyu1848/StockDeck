import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { createServer } from 'vite'
import config from '../vite.config.mjs'

test('개발 서버가 로컬 환경 변수와 비공개 파일을 노출하지 않는다', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'stockdeck-privacy-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const files = [
    '.env',
    '.env.local',
    'data/postgres.url',
    '.stockdeck-ai/session.json',
    'backend/src/private.rs',
    'backup/stockdeck.sqlite3',
    'backup/postgres.password',
    'backup/client.key',
  ]
  for (const path of files) {
    await mkdir(dirname(join(root, path)), { recursive: true })
    await writeFile(join(root, path), 'VITE_STOCKDECK_PRIVATE_TEST=local-only')
  }
  await writeFile(join(root, 'index.html'), '<p>StockDeck</p>')
  const server = await createServer({
    ...config,
    configFile: false,
    root,
    logLevel: 'silent',
    server: { ...config.server, host: '127.0.0.1', port: 0, hmr: false },
  })
  t.after(() => server.close())
  await server.listen()
  const url = server.resolvedUrls.local[0]
  assert.equal(server.config.env.VITE_STOCKDECK_PRIVATE_TEST, undefined)
  const page = await fetch(url, { headers: { origin: 'http://localhost:9000' } })
  assert.equal(page.status, 200)
  assert.equal(page.headers.get('access-control-allow-origin'), null)
  for (const path of files) {
    const res = await fetch(url + path)
    assert.ok([403, 404].includes(res.status), path)
    assert.ok(!(await res.text()).includes('local-only'), path)
  }
})
