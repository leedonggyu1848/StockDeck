import assert from 'node:assert/strict'
import { test } from 'node:test'
import { execFile } from 'node:child_process'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { promisify } from 'node:util'
import { issueText, portalValue, qualitySummary } from '../src/market/quality.ts'

test('원본 대조는 큰 금액의 마지막 자리를 보존하고 가격·주수·종목명을 구별한다', () => {
  assert.equal(portalValue('시가총액', '9007199254740993'), '9,007,199,254,740,993원')
  assert.equal(portalValue('전일 대비', '-1000'), '-1,000원')
  assert.equal(portalValue('거래량', '23000'), '23,000주')
  assert.equal(portalValue('종목명', '00123'), '00123')
  assert.equal(portalValue('등락률', '없음'), '없음')
})

const report = {
  checked: Date.UTC(2025, 0, 9),
  first: Date.UTC(2025, 0, 3),
  latest: Date.UTC(2025, 0, 6),
  through: Date.UTC(2025, 0, 8),
  days: 2,
  empty: 2,
  quotes: 6,
  bars: 4,
  idle: 1,
  noRange: 1,
  unchecked: [],
  issues: [],
  exclusions: [{ time: Date.UTC(2025, 0, 6), codes: ['145210'] }],
  rates: { traded: 2, missing: 0, different: 0 },
}

test('시세 검사는 미거래·0건·일봉 범위 미제공과 기록 누락·등락률 차이를 구별한다', () => {
  const valid = qualitySummary(report)
  assert.ok(valid.ok)
  assert.match(valid.checks.at(-1), /2\/2종목/)
  assert.equal(qualitySummary({ ...report, quotes: 7 }).ok, false)
  assert.equal(qualitySummary({ ...report, unchecked: [report.latest - 1] }).ok, false)
  assert.equal(
    qualitySummary({ ...report, rates: { traded: 2, missing: 1, different: 1 } }).ok,
    false,
  )
  assert.equal(
    qualitySummary({ ...report, quotes: 0, bars: 0, idle: 0, noRange: 0, latest: null }).status,
    '저장된 시세 없음',
  )
  const issue = {
    time: report.first,
    recorded: null,
    actual: 2,
    bars: 1,
    patterns: 0,
    missingMarket: true,
    invalid: 1,
  }
  assert.equal(qualitySummary({ ...report, issues: [issue] }).ok, false)
  assert.match(
    issueText(issue),
    /2025.01.03.*기록 없음.*원본 2건.*일봉 1건.*패턴 0건.*코스피 또는 코스닥 기록 없음.*값 이상 1건/,
  )
})

test('시세 검사 명령은 로컬 조회만 요청하고 검증 이상과 접속 실패를 별도 종료 코드로 알린다', async (t) => {
  let result = report
  let requests = 0
  const server = createServer((req, res) => {
    requests++
    assert.equal(req.url, '/api/v1/market/quality')
    assert.equal(req.method, 'GET')
    if (!result) {
      res.writeHead(500).end('do-not-display')
      return
    }
    res.setHeader('content-type', 'application/json')
    res.end(JSON.stringify(result))
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => server.close())
  const run = (...args) =>
    promisify(execFile)(process.execPath, [
      'scripts/inspect-market.mjs',
      '--port',
      String(server.address().port),
      ...args,
    ])
  const text = await run()
  assert.match(text.stdout, /가격 범위 미제공 145210/)
  assert.deepEqual(JSON.parse((await run('--json')).stdout), { ok: true, ...report })
  result = { ...report, unchecked: [report.first] }
  await assert.rejects(run(), (e) => e.code === 1 && e.stdout.includes('평일 조회 기록 없음'))
  result = null
  await assert.rejects(run(), (e) => e.code === 2 && !e.stderr.includes('do-not-display'))
  assert.equal(requests, 4)
})
