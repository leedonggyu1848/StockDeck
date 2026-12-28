import { postgres } from '../scripts/postgres.mjs'
import { bridge } from '../scripts/ai/bridge.mjs'
import { codexProvider } from '../scripts/ai/codex.mjs'
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { createInterface } from 'node:readline'
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { chromium } from 'playwright-core'
import { chartPng } from './fixtures/chart-png.mjs'
import { backtest, strategies } from '../src/chart/analysis/backtest.ts'
import { seriesChecksum } from '../src/chart/analysis/selection.ts'
import { parseFormula } from '../src/chart/studies/formula.ts'
import { aggregate, dayMs, tradingDay } from '../src/market/series.ts'

let pg, ai

let dataDir, server, browser, root
const start = Date.UTC(2025, 0, 6)
const latest = start + 239 * dayMs
const bounds = { oldest: start, latest }
const secret = 'stockdeck-private-message'
const daily = []

async function seed() {
  const db = new DatabaseSync(join(dataDir, 'stockdeck.sqlite3'))
  db.exec(await readFile('tests/legacy.sql', 'utf8'))
  db.exec('BEGIN')
  const price = db.prepare('INSERT INTO prices VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)')
  const session = db.prepare('INSERT INTO sessions VALUES (?,3,unixepoch())')
  let previous = 1000
  for (let i = 0; i < 240; i++) {
    const time = start + i * dayMs
    const close = Math.round(1000 + Math.sin(i / 5) * 150)
    const volume = i * 5 + 10
    const high = Math.max(close, previous) + 20,
      low = Math.min(close, previous) - 10
    session.run(time)
    daily.push({ time, open: previous, low, high, close, volume })
    price.run(
      '005930',
      time,
      'KOSPI',
      '삼성전자',
      previous,
      high,
      low,
      close,
      close - previous,
      volume,
      close * volume,
      close * 1e6,
      1e6,
    )
    price.run(
      '01999K',
      time,
      'KOSDAQ',
      '테스트기업',
      previous,
      high,
      low,
      close,
      close - previous,
      volume,
      close * volume,
      close * 1e5,
      1e5,
    )
    price.run('000003', time, 'KOSDAQ', '거래정지종목', 0, 0, 0, 1000, 0, 0, 0, 1000, 1)
    previous = close
  }
  // 외부 인증 없이도 1분봉에서 서버 체결 계산까지 검증한다.
  const today = tradingDay(Date.now())
  const insert = db.prepare('INSERT INTO toss_sessions VALUES (?,1,?,?,unixepoch()+120,?)')
  for (let day = today - 6 * dayMs; day <= today; day += dayMs) {
    const rows = daily.map((bar, i) => ({ ...bar, time: day + i * 60_000 }))
    const data = JSON.stringify(day === today ? [] : rows)
    insert.run('005930', 1, day, data)
    insert.run('005930', 0, day, data)
    insert.run('KOSPI', 0, day, data)
  }
  const insertDay = db.prepare('INSERT INTO toss_sessions VALUES (?,0,?, ?,unixepoch()+120,?)')
  // 통합 일봉은 1970년부터 요청하므로 상장 전 날짜에도 빈 세션을 저장한다.
  for (let date = 0; date <= today; date += dayMs) {
    const row = daily[(date - start) / dayMs]
    const raw = row ? [{ ...row, close: row.close + 1 }] : []
    for (const code of ['KOSPI', '005930']) insertDay.run(code, 0, date, JSON.stringify(raw))
    insertDay.run('005930', 1, date, JSON.stringify(row ? [row] : []))
  }
  const profile = {
    name: '테스트 주식회사',
    english: 'Test Inc',
    ceo: '홍길동',
    established: '20011231',
    address: '서울',
    homepage: '',
    fiscalMonth: '12',
    industryCode: '1000',
    filings: [{ time: latest, title: '사업보고서', filer: '테스트', receipt: '20250303000001' }],
  }
  const annual = [
    {
      year: 2024,
      time: start,
      receipt: '20250303000001',
      consolidated: true,
      sales: 1234,
      profit: 234,
      net: null,
      eps: 120,
      bps: 330,
      margin: 18.96,
      roe: null,
      dividend: 10,
    },
  ]
  const cache = db.prepare('INSERT INTO cache VALUES (?,unixepoch(),?)')
  for (const code of ['005930', '01999K']) {
    for (const [key, data] of [
      ['annual.full', annual],
      ['annual.xml', []],
      [
        'quarters.full',
        [1, 2, 3, 4].map((quarter) => ({
          ...annual[0],
          quarter,
          sales: 100 + quarter,
          profit: quarter,
          net: null,
          margin: (quarter * 100) / (100 + quarter),
        })),
      ],
      ['company', profile],
    ]) {
      const updated = code === '005930' ? Math.floor(Date.now() / 1000) : 1
      cache.run('dart.' + key + '.' + code, JSON.stringify({ data, updated, warning: null }))
    }
  }
  db.exec('COMMIT')
  db.close()
}

before(async () => {
  dataDir = await mkdtemp(join(tmpdir(), 'stockdeck-test-'))
  await seed()
  pg = await postgres(true)
  ai = await bridge(
    codexProvider(dataDir, () => spawn(process.execPath, ['tests/fixtures/codex.mjs'])),
    join(dataDir, 'chats'),
  )
  ai.listen(join(dataDir, 'test-ai.sock'))
  await once(ai, 'listening')
  server = spawn('cargo', ['run', '--locked', '--manifest-path', 'backend/Cargo.toml'], {
    env: {
      ...process.env,
      STOCKDECK_DATA_DIR: dataDir,
      STOCKDECK_AI_SOCKET: join(dataDir, 'test-ai.sock'),
      STOCKDECK_DATABASE_URL: pg.url,
      STOCKDECK_PORT: '0',
      STOCKDECK_LOG: 'debug',
      DATA_GO_KR_API_KEY: '',
      OPENDART_API_KEY: '',
      TOSS_CLIENT_ID: '',
      TOSS_CLIENT_SECRET: '',
    },
    stdio: ['ignore', 'pipe', 'inherit'],
  })
  const lines = createInterface({ input: server.stdout })
  root = await new Promise((resolve, reject) => {
    server.once('error', reject)
    server.once('exit', () => reject(Error('테스트 서버 실행 실패')))
    lines.on('line', (line) => {
      if (/^http:\/\/127\.0\.0\.1:\d+\/$/.test(line)) resolve(line)
    })
  })
  browser = await chromium.launch(
    process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' },
  )
})

after(async () => {
  await browser?.close()
  if (server?.pid && server.exitCode === null && server.signalCode === null) {
    const exited = once(server, 'exit')
    server.kill('SIGINT')
    await exited
  }
  ai?.close()
  pg?.close()
  if (dataDir) await rm(dataDir, { recursive: true, force: true })
  if (server?.pid) assert.deepEqual([server.exitCode, server.signalCode], [0, null])
})

test('로컬 서버는 캐시만으로 일·주·월봉 전략과 패턴을 계산하고 로그에 본문이나 쿼리를 기록하지 않는다', async () => {
  const api = root + 'api/v1/'
  const status = await (await fetch(api + 'status')).json()
  assert.equal(status.dartConfigured, false)
  assert.equal(status.sessions, 240)
  assert.ok(status.bytes > 0)
  assert.equal((await fetch(api + 'sync?days=99999', { method: 'POST' })).status, 400)
  const ranks = api + 'stocks/005930/capital-ranks'
  const all = await (await fetch(ranks)).json()
  assert.equal(all.length, 240)
  const partial = await (
    await fetch(ranks + '?oldest=' + daily[11].time + '&latest=' + daily[30].time)
  ).json()
  assert.deepEqual(partial, all.slice(11, 31))
  for (const query of ['?oldest=1', '?oldest=2&latest=1'])
    assert.equal((await fetch(ranks + query)).status, 400)
  assert.equal(status.latest, latest)
  assert.match(status.sync.error, /공공데이터포털 인증키.*DATA_GO_KR_API_KEY/)
  const post = async (path, data) =>
    fetch(api + path, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(data),
    })
  for (const interval of ['일', '주', '월']) {
    const bars = aggregate(daily, interval)
    const range = [1, bars.length - 1]
    for (const rules of [
      strategies.RSI,
      strategies.이동평균,
      { buy: 'C > LAG(C, 1) AND V > 0', sell: 'ABS(EMA(C, 3) - C) > 25 OR MIN(C, 2) = C' },
    ]) {
      const expected = backtest(bars, range, rules, 0.13)
      const request = {
        selection: { code: '005930', interval, range, bounds, checksum: seriesChecksum(bars) },
        costPercent: 0.13,
        buy: parseFormula(rules.buy),
        sell: parseFormula(rules.sell),
      }
      const res = await post('backtest', request)
      assert.equal(res.status, 200)
      const actual = await res.json()
      const updated = [{ ...bars[0], volume: bars[0].volume + 1 }, ...bars.slice(1)]
      const stale = await post('backtest', {
        ...request,
        selection: { ...request.selection, checksum: seriesChecksum(updated) },
      })
      assert.equal(stale.status, 409)
      assert.deepEqual(actual.fills, expected.fills)
      for (const key of ['active', 'hold']) {
        assert.equal(actual[key].curve.length, expected[key].curve.length)
        assert.ok(actual[key].curve.every((v, i) => Math.abs(v - expected[key].curve[i]) < 1e-10))
        assert.ok(Math.abs(actual[key].drawdown - expected[key].drawdown) < 1e-9)
      }
    }
  }
  const query = {
    selection: { code: '005930', interval: '일', bounds, range: [210, 239] },
    all: true,
    horizon: 5,
    volumeWeight: 0.25,
  }
  const hits = await (await post('patterns', query)).json()
  assert.ok(hits.length > 0 && hits.length <= 30)
  assert.ok(hits.every((v) => v.to + 5 < 210 && v.sample.length === 30))
  assert.equal((await post('patterns', { ...query, horizon: 0 })).status, 400)
  assert.equal((await post('chat?token=' + secret, { message: secret })).status, 403)
  const logDir = join(dataDir, 'logs')
  const logs = await Promise.all(
    (await readdir(logDir)).map((f) => readFile(join(logDir, f), 'utf8')),
  )
  assert.match(logs.join(''), /StockDeck ready/)
  assert.ok(!logs.join('').includes(secret))
})

test('React에서 Rust 시세·공시·재무·비교·백테스트·패턴·채팅과 미거래 종목 전환이 동작한다', async (t) => {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  page.setDefaultTimeout(8000)
  const errors = [],
    requests = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('request', (r) => {
    if (!r.url().startsWith(root)) errors.push('외부 요청')
    if (r.url().includes('/api/v1/')) requests.push(r)
  })
  t.after(async () => {
    await page.close()
    assert.deepEqual(errors, [])
  })
  const button = (name) => page.getByRole('button', { name, exact: true })
  const select = async (label, code) => {
    const input = page.getByRole('combobox', { name: label + ' 종목 검색' })
    await input.click()
    await input.fill(code)
    await input.press('Enter')
  }
  await page.goto(root)
  await page.locator('canvas[tabindex]').waitFor()
  await page
    .locator('.chart-legend')
    .getByText(/원주가/)
    .waitFor()
  assert.ok(!requests.some((r) => r.url().includes('/series/')))
  await page.getByText('120원', { exact: true }).waitFor()
  assert.equal(requests.filter((r) => r.url().includes('005930/candles')).length, 1)
  assert.equal(await page.getByText('목데이터').count(), 0)
  assert.equal(await button('5분').count(), 0)
  await button('사용 방법').click()
  await page.getByText(/토스증권 인증 정보를 설정하세요/).waitFor()
  const help = page.locator('.help')
  await page.keyboard.press('ArrowRight')
  await help.getByText('공시 전후 시세', { exact: true }).waitFor()
  await page.keyboard.press('End')
  await help.getByText(/시장 탐색/).waitFor()
  await page.keyboard.press('Escape')
  await page.evaluate(() =>
    localStorage.setItem(
      'stockdeck.krx.studies.templates',
      JSON.stringify([
        { name: '저장한 수급', data: [{ key: 'foreigner', periods: [], color: '#123456' }] },
      ]),
    ),
  )
  await button('보조지표').click()
  await button('템플릿').click()
  await button('저장한 수급').click()
  await page
    .getByRole('alert')
    .filter({ hasText: /외국인 누적 순매수 지표를 사용할 수 없어/ })
    .waitFor()
  assert.ok(
    await page.evaluate(() =>
      localStorage.getItem('stockdeck.krx.studies.templates')?.includes('foreigner'),
    ),
  )
  await button('거래대금과 거래량 균형').waitFor()
  assert.equal(await button('국내 수급').count(), 0)
  await page.keyboard.press('Escape')
  await button('공시 · 사업보고서').click()
  assert.equal(
    await page.locator('.event-list a').getAttribute('href'),
    'https://dart.fss.or.kr/dsaf001/main.do?rcpNo=20250303000001',
  )
  await button('차트 이벤트 닫기').click()
  await button('데이터 관리').click()
  const settings = page.locator('dialog')
  await settings.getByText(/240거래일/).waitFor()
  await settings.getByText(/금융위원회 주식시세정보/).waitFor()
  const coverage = settings.getByRole('region', { name: '시세 수집 기록' })
  await coverage.getByText('연도별 저장 내역').click()
  await coverage.getByRole('cell', { name: '240일' }).waitFor()
  await coverage.getByRole('cell', { name: '720건' }).waitFor()
  assert.equal(await coverage.locator('.coverage-days button').count(), 5)
  await settings.getByLabel('시세 수집 기간').selectOption('1095')
  await button('데이터 관리 닫기').click()
  await page.getByRole('tab', { name: '공시', exact: true }).click()
  assert.equal(
    await page.locator('.filing').getAttribute('href'),
    'https://dart.fss.or.kr/dsaf001/main.do?rcpNo=20250303000001',
  )
  await page.getByRole('tab', { name: '지표 추이', exact: true }).click()
  const trends = page.locator('.indicators')
  await trends.getByText('410억', { exact: true }).waitFor()
  assert.equal(await trends.locator('.ind-metric').count(), 9)
  await trends.getByText('수급 지표 3개 · 토스증권 연결 필요').click()
  await trends.getByText('TOSS_CLIENT_ID').waitFor()
  await trends.getByLabel('지표 묶음').selectOption('수급')
  assert.equal(await trends.locator('.ind-metric').getByText('토스증권 연결 필요').count(), 8)
  assert.ok(!requests.some((r) => r.url().includes('/flows?')))
  await trends.getByLabel('지표 묶음').selectOption('시장')
  await trends.getByText('1위', { exact: true }).waitFor()
  await trends.getByLabel('지표 묶음').selectOption('핵심 지표')
  await trends.getByRole('button', { name: '지표 설정' }).click()
  await trends.getByLabel('손익 기준').selectOption('분기')
  await trends.getByText('104억', { exact: true }).waitFor()
  await trends.getByLabel('손익 기준').selectOption('연간')
  await trends.getByText('1,234억', { exact: true }).waitFor()
  await page.getByRole('tab', { name: '재무', exact: true }).click()
  assert.match(await page.locator('.company-content table').innerText(), /1,234/)
  await button('분기').click()
  await page.locator('.income-table').getByText('24.4Q 연결 ↗').waitFor()
  await button('최근 4분기').click()
  await page.locator('.income-table').getByText('410', { exact: true }).waitFor()
  assert.equal(await page.locator('.income-table tbody tr').count(), 1)
  await button('연간').click()
  await select('회사정보', '01999K')
  await page
    .locator('.company-content')
    .getByText(/저장한 자료/)
    .waitFor()
  await button('종목 비교').click()
  await button('KOSPI 동일가중').click()
  await page.locator('.compare-table tbody button').waitFor()
  await button('차트 보기').click()
  await button('30봉').click()
  await button('현재 구간 백테스트').click()
  const dialog = page.locator('dialog')
  await dialog.getByLabel('매수 조건').fill('1')
  await dialog.getByLabel('매도 조건').fill('0')
  await button('체결 1건 차트에 표시').waitFor()
  await button('전략 실험실').click()
  await dialog.getByLabel('매수 조건').fill('PER > 0 AND SALES = 410')
  await button('단일 종목 실행').click()
  await dialog.getByText('삼성전자 체결 1건 차트에 표시').waitFor()
  await button('유사 패턴').click()
  await dialog.getByLabel('패턴 검색 범위').selectOption('all')
  await dialog.locator('.pattern-row').first().click()
  await page.locator('canvas[tabindex]').waitFor()
  await select('차트', '000003')
  await page.getByText('저장된 기간에 거래가 있는 봉이 없어요.').waitFor()
  await select('차트', '005930')
  await page.locator('canvas[tabindex]').waitFor()
  await button('AI 모델 선택').click()
  await button('Test Light').click()
  const input = page.getByLabel('AI 메시지')
  await input.fill(secret)
  await input.press('Enter')
  // 같은 문장이 스트리밍 도중에도 먼저 보인다. 완료된 응답을 렌더링한 뒤 바로 새로고침한다.
  await page
    .locator('.exchange .ai-answer')
    .getByText(/답변입니다/)
    .waitFor()
  const chat = requests.find((r) => r.url().endsWith('/chat'))
  assert.equal(chat.postDataJSON().question, secret)
  assert.equal(chat.postDataJSON().model, 'test-light')
  assert.equal(chat.postDataJSON().session, null)
  await page.reload()
  await page
    .locator('.exchange .ai-answer')
    .getByText(/답변입니다/)
    .waitFor()
  await button('AI 모델 선택').click()
  await button('Test Pro').click()
  await input.fill('조회')
  await input.press('Enter')
  await page
    .locator('.exchange')
    .getByText(/조회 결과/)
    .waitFor()
  assert.ok(
    requests.some(
      (r) => r.url().endsWith('/chat/query') && r.postDataJSON().data.result.source === 'KRX 일봉',
    ),
  )
  const followUp = requests.findLast((r) => r.url().endsWith('/chat')).postDataJSON()
  assert.match(followUp.session, /^[a-f0-9]{64}$/)
  assert.equal(followUp.model, 'test-pro')
  const sources = page.locator('.chat-sources').last()
  await sources.locator('summary').click()
  await sources.getByText(/일봉 시세 · KRX 일봉 · \d{4}-\d{2}-\d{2}/).waitFor()
  await input.fill('중지')
  await input.press('Enter')
  await page.locator('.chat-panel').getByRole('button', { name: '중지', exact: true }).click()
  await page.getByText(/답변을 중지했어요/).waitFor()
  await button('대화 삭제').click()
  await button('삭제하기').click()
  await page.locator('.welcome').waitFor()
  assert.equal(await page.locator('.exchange').count(), 0)
  const logs = await Promise.all(
    (await readdir(join(dataDir, 'logs'))).map((f) => readFile(join(dataDir, 'logs', f), 'utf8')),
  )
  assert.ok(!logs.join('').includes(secret))
  assert.ok(await page.evaluate(() => !!localStorage.getItem('stockdeck.krx.workspace.v1')))
})

test('OpenDART 조회 실패를 공시가 없는 상태와 구별하고 같은 분석 창에서 재시도한다', async (t) => {
  const p = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  t.after(() => p.close())
  p.setDefaultTimeout(6000)
  await p.route(
    '**/api/v1/stocks/005930/company',
    (route) => route.fulfill({ status: 502, json: { message: '공시 조회 오류' } }),
    { times: 1 },
  )
  await p.goto(root)
  const button = (name) => p.getByRole('button', { name, exact: true })
  await button('현재 구간 백테스트').click()
  await button('관련 공시').click()
  const list = p.locator('.event-list')
  await list.getByText(/공시 조회 오류/).waitFor()
  assert.equal(await list.locator('.empty-message').count(), 0)
  await list.getByRole('button', { name: '다시 시도' }).click()
  await list.getByText('사업보고서', { exact: true }).waitFor()
  assert.equal(await list.getByRole('alert').count(), 0)
})

test('비교 종목의 시세 누락과 실제 0%를 화면 범례와 PNG에 똑같이 표시한다', async (t) => {
  const constant = daily.map((b) => ({ ...b, open: 100, high: 100, low: 100, close: 100 }))
  const late = constant.slice(-5)
  late[4] = { ...late[4], high: 110, close: 110 }
  for (const [name, rows, expected] of [
    ['마지막 봉 누락', daily.slice(0, -1), '—'],
    ['기준 봉 누락 후 최초 공통 봉부터 비교', late, '+10.00%'],
    ['전 구간 누락', [], '—'],
    ['실제 0%', constant, '0.00%'],
  ]) {
    await t.test(name, async (t) => {
      const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
      t.after(() => page.close())
      page.setDefaultTimeout(5000)
      await page.route('**/api/v1/stocks/01999K/candles*', (r) => r.fulfill({ json: rows }))
      await page.goto(root)
      const button = (name) => page.getByRole('button', { name, exact: true })
      await button('종목 비교').click()
      await button('테스트기업').click()
      const table = page.locator('.compare-table')
      if (rows.length) await button('테스트기업 비교 해제').waitFor()
      else await table.getByText('비교할 공통 거래일이 부족해요.').waitFor()
      await button('차트 보기').click()
      const legend = await page.locator('.compare-legend .series-label').textContent()
      assert.equal(legend, '테스트기업 ' + expected)
      const png = await chartPng(page)
      assert.match(png.name, /\.png$/)
      assert.deepEqual(
        png.labels.filter((s) => s.includes('테스트기업')),
        [legend],
      )
    })
  }
})

test('비교 시세가 도착한 동안에만 백분율 축을 고정하고 메뉴와 설정에서 이전 축을 보존한다', async (t) => {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  const pending = Promise.withResolvers()
  t.after(async () => {
    pending.resolve()
    await page.close()
  })
  page.setDefaultTimeout(5000)
  await page.route('**/api/v1/stocks/01999K/candles*', async (r) => {
    await pending.promise
    await r.continue()
  })
  await page.goto(root)
  const button = (name) => page.getByRole('button', { name, exact: true })
  const plot = page.locator('.price-plot')
  const scale = button('가격 축 표시')
  await scale.click()
  await button('로그').click()
  await button('종목 비교').click()
  await button('테스트기업').click()
  await page.getByText(/비교 시세를 불러오고 있어요/).waitFor()
  await button('차트 보기').click()
  assert.equal(await scale.innerText(), '로그')
  assert.equal(await plot.getAttribute('data-price-scale'), '로그')
  pending.resolve()
  await page.locator('.price-plot[data-price-scale="백분율"]').waitFor()
  assert.equal(await scale.innerText(), '백분율 · 비교 중')
  await scale.click()
  assert.ok(await button('로그').isDisabled())
  assert.equal(await button('백분율').getAttribute('aria-pressed'), 'true')
  await page.getByText(/로그 축으로 돌아가요/).waitFor()
  await button('가격 축 자동 맞춤').click()
  await button('차트 설정').click()
  assert.ok(await button('일반').isDisabled())
  assert.equal(await button('백분율').getAttribute('aria-pressed'), 'true')
  await button('적용').click()
  await button('종목 비교').click()
  await button('비교 초기화').click()
  await button('차트 보기').click()
  assert.equal(await scale.innerText(), '로그')
  assert.equal(await plot.getAttribute('data-price-scale'), '로그')
})

test('시세가 하나도 없을 때 키 오류를 알리고 사용자가 선택해야 데모를 연다', async (t) => {
  const p = await browser.newPage()
  t.after(() => p.close())
  p.setDefaultTimeout(5000)
  await p.route('**/api/v1/market', (route) =>
    route.fulfill({
      json: {
        status: {
          latest: null,
          oldest: null,
          sync: { error: '인증키를 확인하세요.', running: false },
        },
        listings: [],
      },
    }),
  )
  await p.goto(root)
  await p.getByRole('alert').waitFor()
  assert.equal(await p.locator('canvas').count(), 0)
  await p.getByText('예시 데이터로 열기').click()
  await p.getByText('목데이터', { exact: false }).waitFor()
})

test('종목 검색의 KRX 기준일·시장별 순위는 저장된 목록에서 계산하고 키보드로 선택한다', async (t) => {
  const p = await browser.newPage()
  t.after(() => p.close())
  p.setDefaultTimeout(4500)
  await p.route('**/api/v1/market', async (route) => {
    const json = await (await route.fetch()).json()
    for (const s of json.listings)
      s.rate = s.code === '005930' ? 1 : s.code === '01999K' ? -2 : null
    json.archive = [{ ...json.listings[0], code: '000007', name: '보관 전용' }]
    await route.fulfill({ json })
  })
  await p.goto(root)
  await p.locator('canvas[tabindex]').waitFor()
  await p.getByText('120원', { exact: true }).waitFor()
  const requested = []
  p.on('request', (r) => {
    if (r.url().includes('/api/v1/')) requested.push(r.url())
  })
  const input = p.getByRole('combobox', { name: '차트 종목 검색', exact: true })
  const results = p.locator('.search-results')
  await input.click()
  await results
    .getByText('KRX 종가 · ' + new Date(latest).toISOString().slice(0, 10).replaceAll('-', '.'))
    .waitFor()
  assert.equal(await results.getByRole('listbox').getByRole('option').count(), 3)
  await results.getByText('미거래 1').waitFor()
  await results
    .getByRole('option', { name: /거래정지종목/ })
    .getByText('미거래')
    .waitFor()
  await input.press('Tab')
  const market = results.getByLabel('순위 시장')
  assert.ok(await market.evaluate((n) => n === document.activeElement))
  await market.selectOption('KOSDAQ')
  const order = results.getByLabel('종목 순위 기준')
  await order.selectOption('거래량')
  await results.getByText('0주', { exact: true }).waitFor()
  await results.getByText('하락 1').waitFor()
  await order.selectOption('상승률')
  assert.equal(await results.getByRole('listbox').getByRole('option').count(), 1)
  await order.press('Shift+Tab')
  await market.press('Shift+Tab')
  assert.ok(await input.evaluate((n) => n === document.activeElement))
  await input.fill('보관 전용')
  await results.getByText('일치하는 종목이 없어요.').waitFor()
  await input.fill('')
  assert.deepEqual(requested, [])
  await input.press('Enter')
  assert.equal(await input.inputValue(), '테스트기업')
})

async function connectToss(page) {
  await page.route('**/api/v1/market', async (route) => {
    const json = await (await route.fetch()).json()
    json.status.tossConfigured = true
    await route.fulfill({ json })
  })
}

test('기존 기본 차트는 토스 수정주가를 자동 조회하고 임시 KRX 전환 후 다시 열면 토스 원주가를 요청한다', async (t) => {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  t.after(() => page.close())
  page.setDefaultTimeout(5000)
  const legend = page.locator('.chart-legend')
  const button = (name) => page.getByRole('button', { name, exact: true })
  await page.goto(root)
  await legend.getByText(/원주가/).waitFor()
  await button('주').click()
  await legend.getByText(/주봉/).waitFor()
  await connectToss(page)
  await page.addInitScript(() => {
    window.EventSource = class {
      close() {}
    }
  })
  await page.route('**/api/v1/calendar', (route) =>
    route.fulfill({ json: { today: { date: '2026-09-02', integrated: null } } }),
  )
  await page.route('**/api/v1/stocks/005930/price', (route) =>
    route.fulfill({ json: { lastPrice: '1000', timestamp: null } }),
  )
  const queries = []
  await page.route('**/api/v1/series/005930?*', (route) => {
    queries.push(new URL(route.request().url()).searchParams.get('adjusted'))
    return route.fulfill({ status: 503, json: { message: '통합 시세 조회 실패' } })
  })
  await page.reload()
  await page.getByText(/통합 시세 조회 실패/).waitFor()
  await button('다시 시도').click()
  await page.getByText(/통합 시세 조회 실패/).waitFor()
  assert.deepEqual(queries, ['true', 'true'])
  await button('KRX 일봉으로').click()
  await legend.getByText(/일봉.*원주가/).waitFor()
  await page.reload()
  await page.getByText(/통합 시세 조회 실패/).waitFor()
  assert.deepEqual(queries, ['true', 'true', 'false'])
})

test('토스증권 체결·호가를 창끼리 공유하고 수급 단위 및 분봉 서버 분석을 유지한다', async (t) => {
  const page = await browser.newPage({ viewport: { width: 1500, height: 920 } })
  page.setDefaultTimeout(8000)
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  t.after(async () => {
    await page.close()
    assert.deepEqual(errors, [])
  })
  await connectToss(page)
  const timestamp = '2026-09-02T09:12:00+09:00'
  await page.route('**/api/v1/stocks/005930/limits', (route) =>
    route.fulfill({ json: { timestamp, upperLimitPrice: '16200', lowerLimitPrice: '8750' } }),
  )
  await page.route('**/api/v1/stocks/005930/warnings', (route) =>
    route.fulfill({ json: [{ warningType: 'VI_STATIC', exchange: 'KRX' }] }),
  )
  await page.route('**/api/v1/calendar', (route) =>
    route.fulfill({
      json: {
        today: { date: '2026-09-02', integrated: null },
        nextBusinessDay: { date: '2026-09-03' },
      },
    }),
  )
  await page.route('**/api/v1/sectors', (route) =>
    route.fulfill({ json: [{ sectorId: '169', name: '반도체', depth: 0, parentSectorId: null }] }),
  )
  await page.route('**/api/v1/sectors/169/benchmark?*', (route) =>
    route.fulfill({ json: { name: '반도체', symbols: ['005930', '01999K'], points: daily } }),
  )
  let reads = 0
  await page.route('**/api/v1/stocks/005930/price', (route) => {
    reads++
    return route.fulfill({ json: { lastPrice: '12345', timestamp } })
  })
  await page.route('**/api/v1/stocks/005930/orderbook', (route) =>
    route.fulfill({
      json: {
        timestamp,
        asks: [
          { price: '12500', volume: '81' },
          { price: '12600', volume: '18' },
        ],
        bids: [{ price: '12400', volume: '13' }],
      },
    }),
  )
  await page.route('**/api/v1/stocks/005930/flows?*', (route) =>
    route.fulfill({
      json: {
        records: [
          {
            time: tradingDay(Date.now()) - dayMs,
            retail: 13,
            foreign: 21,
            institute: -34,
            credit: null,
            shortRatio: 2.51,
            loan: 242,
          },
        ],
        warnings: [],
        investors: {
          unit: 'SHARES',
          records: [
            {
              time: tradingDay(Date.now()) - dayMs,
              groups: {
                foreigner: { net: 21 },
                individual: { net: 13 },
                institution: { net: -34 },
              },
            },
          ],
        },
      },
    }),
  )
  let rankingReads = 0
  await page.route('**/api/v1/rankings/investors', (route) => {
    rankingReads++
    const rank = (symbol, rank, amount) => ({ symbol, rank, amount, currency: 'KRW' })
    return route.fulfill({
      json: {
        individual: { rankedAt: null, netBuyRankings: [], netSellRankings: [] },
        institution: {
          rankedAt: timestamp,
          netBuyRankings: [rank('005930', 1, '325000000')],
          netSellRankings: [],
        },
        foreigner: {
          rankedAt: timestamp,
          netBuyRankings: [rank('069500', 1, '900000000'), rank('01999K', 2, '610000000')],
          netSellRankings: [rank('005930', 1, '212000000')],
        },
      },
    })
  })
  await page.route('**/api/v1/markets/KOSPI/investors', (route) =>
    route.fulfill({
      json: {
        unit: 'KRW',
        records: [
          {
            time: latest,
            groups: {
              foreigner: { net: -500_000_000 },
              bank: { buy: 200_000_000, sell: 75_000_000, net: 125_000_000 },
            },
          },
        ],
      },
    }),
  )
  await page.addInitScript(() => {
    window.EventSource = class {
      constructor(url) {
        this.url = url
        this.emit = (data) => this.onmessage({ data: JSON.stringify(data) })
        window.feed = this
        setTimeout(
          () =>
            this.emit({ kind: 'state', subscribed: ['trade:kr:005930', 'orderbook:kr:005930'] }),
          0,
        )
      }
      close() {}
    }
  })
  const button = (name) => page.getByRole('button', { name, exact: true })
  const tab = (name) => page.getByRole('tab', { name, exact: true })
  const series = []
  page.on('request', (request) => {
    const url = new URL(request.url())
    if (url.pathname.includes('/series/')) series.push(url)
  })
  await page.goto(root)
  const legend = page.locator('.chart-legend')
  await legend.getByText(/수정주가/).waitFor()
  assert.ok(series.length > 0)
  assert.ok(series.every((url) => url.searchParams.get('adjusted') === 'true'))
  const initial = series.filter((url) => url.searchParams.get('oldest') === '0').length
  assert.equal(initial, 1)
  for (const interval of ['주', '월', '일']) {
    await button(interval).click()
    await legend.getByText(new RegExp(interval + '봉.*수정주가')).waitFor()
  }
  assert.equal(series.filter((url) => url.searchParams.get('oldest') === '0').length, initial)
  await button('차트 유형').click()
  assert.equal(await page.getByRole('checkbox', { name: /수정주가/ }).count(), 0)
  await page.keyboard.press('Escape')
  await button('차트 설정').click()
  assert.equal(await page.getByLabel('시세 기준').inputValue(), 'toss-adjusted')
  assert.equal(await page.getByRole('checkbox', { name: /수정주가/ }).count(), 0)
  await page.keyboard.press('Escape')
  await page.locator('.live-price i[data-active="true"]').first().waitFor()
  assert.equal(reads, 1)
  await button('사용 방법').click()
  await page.getByText(/수정주가로 열려요/).waitFor()
  await page
    .locator('.help')
    .getByText(/시장에서 연 차트는 KRX 원주가/)
    .waitFor()
  await page.keyboard.press('Escape')
  await tab('호가').click()
  await page.locator('.book-table').waitFor()
  await page.locator('.book-limits').getByText('16,200원').waitFor()
  await page
    .locator('.warning-stock')
    .getByText(/정적 VI/)
    .waitFor()
  assert.equal(await page.locator('.book-table .price').first().textContent(), '12,500')
  await page.waitForFunction(() => window.feed.url.endsWith('book=005930'))
  await page.evaluate(() => {
    const timestamp = '2026-09-02T09:12:43+09:00'
    window.feed.emit({ kind: 'trade', code: '005930', timestamp, price: '12510' })
    window.feed.emit({
      kind: 'book',
      code: '005930',
      book: { timestamp, asks: [], bids: [{ price: '12510', volume: '56' }] },
    })
  })
  await page.locator('.book-table .bid.price').getByText('12,510', { exact: true }).waitFor()
  await page.locator('.company-panel .live-price').click()
  await page.waitForFunction(
    () =>
      [...document.querySelectorAll('.live-price b')].filter((b) => b.textContent === '12,510원')
        .length === 2,
  )
  assert.equal(reads, 2)
  await page.evaluate(() => window.feed.onerror())
  await page.locator('.book-status').getByText(/15초/).waitFor()
  await tab('수급').click()
  await page.locator('.stock-trends').getByText('2.51%').waitFor()
  assert.match(await page.locator('.trend-details').innerText(), /242억원/)
  assert.match(await page.locator('.flow-cards').innerText(), /\+21/)
  await button('KOSPI').click()
  await page
    .locator('.stock-trends')
    .getByText(/단위 억 원/)
    .waitFor()
  await button('기관 상세').click()
  await page.locator('.investor-table').getByText('+1.25', { exact: true }).waitFor()
  assert.equal(await page.locator('.trend-details').count(), 0)
  assert.equal(rankingReads, 0)
  await button('금액 순위').click()
  const ranks = page.getByRole('table', { name: '현재 종목 투자자별 금액 순위' })
  await ranks.getByText('-2.12', { exact: true }).waitFor()
  await ranks.getByText('+3.25', { exact: true }).waitFor()
  await ranks.getByText('미발표').waitFor()
  const list = page.locator('.ranking-table')
  await list.getByText('2', { exact: true }).waitFor()
  await list.getByText('6.1', { exact: true }).waitFor()
  assert.equal(await list.locator('tbody tr').count(), 1)
  await button('순매도').click()
  await list.getByText('2.12', { exact: true }).waitFor()
  await button('기관').click()
  await page.getByText('표시할 순위가 없어요.').waitFor()
  await button('순매수').click()
  await button('삼성전자 차트 열기').waitFor()
  assert.equal(rankingReads, 1)
  await button('5분').click()
  await button('분봉 조회 기간').waitFor()
  await page.locator('canvas[tabindex]').waitFor()
  const sent = page.waitForRequest('**/api/v1/backtest')
  await button('현재 구간 백테스트').click()
  const dialog = page.locator('dialog')
  await dialog.getByLabel('매수 조건').fill('1')
  await dialog.getByLabel('매도 조건').fill('0')
  await button('체결 1건 차트에 표시').waitFor()
  const selection = (await sent).postDataJSON().selection
  assert.equal(selection.interval, '5분')
  assert.equal(selection.adjusted, true)
  assert.equal(selection.expected, 288)
  await page.keyboard.press('Escape')
  await button('종목 비교').click()
  await button('KOSPI 지수').click()
  await page.locator('.compare-table tbody button').waitFor()
  assert.ok(
    series.some(
      (url) => url.pathname.endsWith('/KOSPI') && url.searchParams.get('adjusted') === 'false',
    ),
  )
  await button('차트 보기').click()
  await button('일').click()
  await button('종목 비교').click()
  await page.getByLabel('국내 섹터 비교').selectOption('sector:169')
  await page.locator('.compare-table').getByText('반도체 동일가중', { exact: true }).waitFor()
  await page
    .locator('.sector-picker')
    .getByText(/현재 종목 포함/)
    .waitFor()
  await button('차트 보기').click()
  await button('차트 유형').click()
  await button('원주가').click()
  await page
    .locator('.chart-legend')
    .getByText(/원주가/)
    .waitFor()
  const backtestRequest = page.waitForRequest('**/api/v1/backtest')
  await button('현재 구간 백테스트').click()
  await dialog.getByLabel('매수 조건').fill('1')
  await dialog.getByLabel('매도 조건').fill('0')
  await button('체결 1건 차트에 표시').waitFor()
  const raw = (await backtestRequest).postDataJSON().selection
  assert.equal(raw.unified, true)
  assert.equal(raw.adjusted, false)
  await page.keyboard.press('Escape')
  await button('차트 유형').click()
  assert.equal(await button('원주가').getAttribute('aria-pressed'), 'true')
  assert.equal(await button('KRX 원주가').count(), 0)
  await button('수정주가').click()
  await legend.getByText(/수정주가/).waitFor()
  await button('차트 설정').click()
  assert.deepEqual(await page.getByLabel('시세 기준').locator('option').allTextContents(), [
    '수정주가',
    '원주가',
  ])
  await page.getByLabel('시세 기준').selectOption('toss-raw')
  await button('적용').click()
  await legend.getByText(/원주가/).waitFor()
  await button('차트 유형').click()
  assert.equal(await button('원주가').getAttribute('aria-pressed'), 'true')
  await page.keyboard.press('Escape')
  await button('차트 설정').click()
  await button('기본값').click()
  await button('적용').click()
  await legend.getByText(/수정주가/).waitFor()
})

test('첫 100건 이후의 공시도 검색하고 연도와 차트 이벤트 필터를 바꾼다', async (t) => {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  t.after(() => page.close())
  page.setDefaultTimeout(7000)
  const rows = Array.from({ length: 101 }, (_, i) => ({
    receipt: String(20250505000000 + i),
    time: latest - i * dayMs,
    title: i === 100 ? '현금ㆍ현물배당결정' : '기타보고 ' + i,
    filer: '테스트',
  }))
  const envelope = (data) => ({ data, updated: 1, warning: null })
  await page.route('**/api/v1/stocks/005930/company', async (route) => {
    const result = await (await route.fetch()).json()
    result.data.filings = rows.slice(0, 100)
    result.data.filingCount = rows.length
    await route.fulfill({ json: result })
  })
  let count = 0
  await page.route('**/api/v1/stocks/005930/filings*', (route) => {
    const year = new URL(route.request().url()).searchParams.get('year')
    if (!year) count++
    return route.fulfill({
      json: envelope(year ? [{ ...rows[0], title: year + '년 보고서' }] : rows),
    })
  })
  await page.goto(root)
  await page.getByRole('tab', { name: '공시', exact: true }).click()
  await page.locator('.filing-controls').getByText(/101건/).waitFor()
  assert.equal(await page.locator('.filing').count(), 50)
  const input = page.getByRole('searchbox', { name: '공시 검색' })
  const border = await input.evaluate((el) => ({
    height: el.offsetHeight,
    border: getComputedStyle(el).borderWidth,
  }))
  assert.ok(border.height >= 28 && border.border !== '0px')
  await input.fill('배당결정')
  await page.locator('.filing').getByText('현금ㆍ현물배당결정').waitFor()
  await page.getByText('검색 결과 1건 · 전체 101건').waitFor()
  await input.fill('일치하는 회사가 없음')
  await page.getByText('일치하는 공시가 없어요.').waitFor()
  await page.getByRole('button', { name: '검색어 지우기' }).click()
  assert.equal(await input.inputValue(), '')
  assert.ok(await input.evaluate((el) => el === document.activeElement))
  assert.equal(await page.locator('.filing').count(), 50)
  await page.getByLabel('공시 조회 기간').selectOption('1999')
  await page
    .locator('.filing')
    .getByText(/1999년 보고서/)
    .waitFor()
  await page.getByLabel('공시 조회 기간').selectOption('0')
  assert.equal(count, 1)
  await page.getByRole('button', { name: '현재 구간 백테스트' }).click()
  await page.getByRole('button', { name: '관련 공시', exact: true }).click()
  await page.locator('.event-list .more-filings').click()
  const entry = page.locator('.event-list details').filter({ hasText: '현금ㆍ현물배당결정' })
  await entry.locator('summary').click()
  assert.match(await entry.innerText(), /배당락일 별도/)
  assert.equal(count, 1)
})

test('과거 분석 구간의 연도별 공시를 선택해 다시 조회하고 회사정보와 공유한다', async (t) => {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  t.after(() => page.close())
  page.setDefaultTimeout(6000)
  await page.clock.setFixedTime(new Date('2027-02-01T09:00:00+09:00'))
  const button = (name) => page.getByRole('button', { name, exact: true })
  let requests = 0
  await page.route('**/api/v1/stocks/005930/filings*', (route) => {
    const query = new URL(route.request().url()).search
    assert.equal(query, '?year=2025')
    if (++requests === 1)
      return route.fulfill({ status: 502, json: { message: '연도별 조회 실패' } })
    return route.fulfill({
      json: {
        updated: 1,
        warning: null,
        data: [
          { time: latest, title: '사업보고서', filer: '테스트', receipt: '20250303000001' },
          {
            time: latest - dayMs,
            title: '주식분할결정',
            filer: '테스트',
            receipt: '20250901000001',
          },
          { time: start, title: '구간 밖 공시', filer: '테스트', receipt: '20250106000001' },
        ],
      },
    })
  })
  await page.goto(root)
  await button('현재 구간 백테스트').click()
  await button('관련 공시').click()
  const list = page.locator('.event-list')
  await button('2025년 공시 불러오기').waitFor()
  assert.equal(requests, 0)
  await button('2025년 공시 불러오기').click()
  await list.getByText(/연도별 조회 실패/).waitFor()
  await list.getByRole('button', { name: '다시 시도' }).click()
  await list.getByText('주식분할결정', { exact: true }).waitFor()
  assert.equal(await list.getByText('사업보고서', { exact: true }).count(), 1)
  assert.equal(await list.getByText('구간 밖 공시').count(), 0)
  await button('2025년 공시 반영됨').waitFor()
  await page.keyboard.press('Escape')
  await page.getByRole('tab', { name: '공시', exact: true }).click()
  await page.getByLabel('공시 조회 기간').selectOption('2025')
  await page.locator('.filing').getByText('주식분할결정 ↗', { exact: true }).waitFor()
  await page.locator('.filing').getByText('구간 밖 공시 ↗', { exact: true }).waitFor()
  await page.getByRole('tab', { name: '지표 추이', exact: true }).click()
  await page.locator('.ind-events [title*="주식분할결정"]').waitFor()
  await page.locator('.ind-archives summary').click()
  await button('2025년 공시 반영됨').waitFor()
  assert.equal(requests, 2)
})

test('연도별 공시 검색에서 연 차트를 닫아도 해당 행 위치와 더 보기 범위를 유지한다', async (t) => {
  const p = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  t.after(() => p.close())
  p.setDefaultTimeout(5000)
  const rows = Array.from({ length: 80 }, (_, i) => ({
    time: latest - i * dayMs,
    title: '자기주식 보고서 ' + i,
    receipt: String(20250101000001 + i),
    filer: '테스트',
  }))
  await p.route('**/api/v1/stocks/005930/filings*', (route) =>
    route.fulfill({ json: { data: rows, updated: 1, warning: null } }),
  )
  await p.goto(root)
  const tab = (name) => p.getByRole('tab', { name, exact: true })
  await tab('공시').click()
  const search = p.getByLabel('공시 검색')
  const year = p.getByLabel('공시 조회 기간')
  await year.selectOption('2025')
  await search.fill('자기주식')
  await p.getByRole('button', { name: /공시 더 보기/ }).click()
  const button = p.getByRole('button', { name: /자기주식 보고서 62 ·/ })
  await button.focus()
  const top = await p.locator('.company-scroll').evaluate(async (el) => {
    await new Promise(requestAnimationFrame)
    return el.scrollTop
  })
  assert.ok(top > 0)
  await button.press('Enter')
  await p.locator('.target-caption').waitFor()
  await p
    .locator('.pane')
    .filter({ has: p.locator('.target-caption') })
    .locator('.tab.is-active .tab-close')
    .click()
  assert.equal(await search.inputValue(), '자기주식')
  assert.equal(await year.inputValue(), '2025')
  assert.equal(await p.locator('.filing').count(), 80)
  assert.equal(await p.locator('.company-scroll').evaluate((el) => el.scrollTop), top)
  assert.ok(await button.evaluate((el) => el === document.activeElement))
  await tab('지표 추이').click()
  await tab('공시').click()
  assert.equal(await search.inputValue(), '자기주식')
  assert.equal(await year.inputValue(), '2025')
  assert.equal(await p.locator('.company-scroll').evaluate((el) => el.scrollTop), top)
})

test('데이터 관리와 구간 분석 중에도 분봉을 갱신하고 예약을 놓쳤을 때만 닫자마자 보충한다', async (t) => {
  const p = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  t.after(() => p.close())
  p.setDefaultTimeout(5000)
  const date = '2026-12-21'
  const at = (minute) => new Date(date + 'T13:' + minute + ':10+09:00')
  const errors = []
  p.on('pageerror', (err) => errors.push(err.message))
  t.after(() => assert.deepEqual(errors, []))
  await p.clock.install({ time: at('15') })
  const base = Date.parse(date + 'T13:00:00+09:00')
  await p.addInitScript(() => {
    window.EventSource = class {
      constructor() {
        window.stream = this
      }
      close() {}
    }
  })
  await connectToss(p)
  await p.route('**/api/v1/calendar', (r) =>
    r.fulfill({
      json: {
        nextBusinessDay: { date: '2026-12-22', integrated: null },
        previousBusinessDay: { date: '2026-12-18', integrated: null },
        today: {
          date,
          integrated: {
            preMarket: null,
            afterMarket: null,
            regularMarket: {
              startTime: date + 'T09:00:00+09:00',
              endTime: date + 'T15:30:00+09:00',
            },
          },
        },
      },
    }),
  )
  await p.route('**/api/v1/stocks/005930/price', (r) =>
    r.fulfill({ json: { lastPrice: '12500', timestamp: at('15').toISOString() } }),
  )
  const requests = []
  await p.route('**/api/v1/series/005930?*', (route) => {
    const q = new URL(route.request().url()).searchParams
    if (q.get('minute') !== 'true') return route.fulfill({ json: q.get('history') ? [] : daily })
    requests.push([+q.get('oldest'), +q.get('latest')])
    const count = [15, 18, 21, 24][requests.length - 1] ?? 25
    return route.fulfill({
      json: daily.slice(0, count).map((v, i) => ({ ...v, time: base + i * 60000 })),
    })
  })
  await p.route('**/api/v1/backtest', (r) =>
    r.fulfill({ status: 409, json: { message: '모의 응답' } }),
  )
  await p.goto(root)
  const button = (name) => p.getByRole('button', { name, exact: true })
  await button('1분').click()
  const time = p.locator('.chart-updates .candle-time')
  await time.filter({ hasText: /완성 1분봉 12\.21 13:14/ }).waitFor()
  await button('데이터 관리').click()
  await p.clock.fastForward(180000)
  await p.evaluate(() =>
    window.stream.onmessage({
      data: JSON.stringify({
        kind: 'trade',
        code: '005930',
        price: '12600',
        timestamp: new Date().toISOString(),
      }),
    }),
  )
  await p.locator('.chart-updates .live-price').filter({ hasText: /13:18/ }).waitFor()
  await time.filter({ hasText: /13:17/ }).waitFor()
  await button('데이터 관리 닫기').click()
  assert.equal(requests.length, 2)
  await button('현재 구간 백테스트').click()
  await button('통계').click()
  const summary = p.locator('dialog .analysis-grid dd')
  const initial = await summary.allTextContents()
  await p.clock.fastForward(180000)
  await button('새 시세 반영').waitFor()
  assert.equal(requests.length, 3)
  assert.deepEqual(await summary.allTextContents(), initial)
  await button('새 시세 반영').click()
  assert.notDeepEqual(await summary.allTextContents(), initial)
  await p.clock.setSystemTime(at('24'))
  await p.keyboard.press('Escape')
  await time.filter({ hasText: /13:23/ }).waitFor()
  await p.clock.fastForward(20000)
  assert.equal(requests.length, 4)
  assert.ok(
    requests.slice(1).every(([oldest, latest]) => oldest === Date.parse(date) && latest === oldest),
  )
  assert.equal(await time.locator('strong').count(), 0)
})

test('거래 중 숨겼던 차트를 장 마감 뒤 다시 열면 오늘 분봉만 한 번 더 받는다', async (t) => {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  t.after(() => page.close())
  page.setDefaultTimeout(5000)
  const date = '2026-12-21'
  const at = (hh) => new Date(date + 'T' + hh + ':10+09:00')
  const today = Date.parse(date)
  const button = (name) => page.getByRole('button', { name, exact: true })
  await page.clock.setFixedTime(at('13:20'))
  await page.addInitScript(() => {
    window.EventSource = class {
      close() {}
    }
  })
  await connectToss(page)
  await page.route('**/api/v1/calendar', (route) =>
    route.fulfill({
      json: {
        today: {
          date,
          integrated: {
            regularMarket: {
              startTime: at('09:00').toISOString(),
              endTime: at('15:30').toISOString(),
            },
          },
        },
      },
    }),
  )
  await page.route('**/api/v1/stocks/005930/price', (route) =>
    route.fulfill({ json: { lastPrice: '1000', timestamp: null } }),
  )
  const queries = []
  await page.route('**/api/v1/series/005930?*', (route) => {
    const query = new URL(route.request().url()).searchParams
    assert.equal(query.get('adjusted'), 'true')
    if (query.get('minute') === 'false')
      return route.fulfill({
        json: daily.filter(
          (b) => b.time >= Number(query.get('oldest')) && b.time <= Number(query.get('latest')),
        ),
      })
    queries.push([Number(query.get('oldest')), Number(query.get('latest'))])
    const price = queries.length === 1 ? 12345 : 12567
    return route.fulfill({
      json: [{ ...daily[0], time: today, open: price, high: price, low: price, close: price }],
    })
  })
  await page.goto(root)
  await button('1분').click()
  await page.locator('.chart-legend').getByText('12,345원').waitFor()
  await button('일').click()
  await page
    .locator('.chart-legend')
    .getByText(/수정주가/)
    .waitFor()
  await page.clock.setFixedTime(at('21:10'))
  await button('1분').click()
  await page.locator('.chart-legend').getByText('12,567원').waitFor()
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
  await button('일').click()
  await page
    .locator('.chart-legend')
    .getByText(/수정주가/)
    .waitFor()
  await button('1분').click()
  await page.locator('.chart-legend').getByText('12,567원').waitFor()
  assert.deepEqual(queries, [
    [today - 6 * dayMs, today],
    [today, today],
  ])
})

test('10만 봉 백테스트의 두 곡선과 대량 체결 내역을 표시한다', async (t) => {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  t.after(() => page.close())
  page.setDefaultTimeout(8000)
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  const values = Array.from({ length: 100001 }, (_, i) => 1 + Math.sin(i) / 10)
  const performance = { curve: values, drawdown: -10, profit: 1 }
  const fills = Array.from({ length: 1000 }, (_, i) => ({
    time: start + i * 60000,
    price: 1000,
    side: i % 2 ? 'sell' : 'buy',
  }))
  await page.route('**/api/v1/backtest', (route) =>
    route.fulfill({ json: { active: performance, hold: performance, fills } }),
  )
  await page.goto(root)
  await page.getByRole('button', { name: '현재 구간 백테스트', exact: true }).click()
  const paths = page.locator('.analysis-trend path')
  await paths.first().waitFor()
  assert.equal(await paths.count(), 2)
  assert.ok((await paths.first().getAttribute('d')).length < 20000)
  const rows = page.locator('.fill-list .row')
  assert.equal(await rows.count(), 0)
  await page.getByText('모의 거래 내역', { exact: false }).click()
  await rows.first().waitFor()
  assert.equal(await rows.count(), 100)
  await page.getByText('100건 더 보기').click()
  assert.equal(await rows.count(), 200)
  assert.deepEqual(errors, [])
})

test('토스 미연결 상태에서도 저장한 개인 지표와 표의 연결 안내를 유지한다', async (t) => {
  const page = await browser.newPage()
  t.after(() => page.close())
  page.setDefaultTimeout(4500)
  await page.addInitScript(() =>
    localStorage.setItem('stockdeck.krx.company.indicators', '["price","creditRate"]'),
  )
  await page.goto(root)
  await page.getByRole('tab', { name: '지표 추이', exact: true }).click()
  const trends = page.locator('.indicators')
  await trends.locator('.ind-grid').getByText('토스증권 연결 필요').waitFor()
  assert.equal(await trends.locator('.ind-metric').count(), 2)
  assert.equal(await trends.getByLabel('지표 묶음').inputValue(), '직접 선택')
  await trends.getByRole('button', { name: '표', exact: true }).click()
  await trends.locator('th').getByText('토스증권 연결 필요').waitFor()
})

test('저장한 지표에 수급이 없으면 조회하지 않고 수급 실패·재시도·기간 미제공·0을 구분한다', async (t) => {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  t.after(() => page.close())
  page.setDefaultTimeout(6000)
  await connectToss(page)
  await page.addInitScript(() => {
    localStorage.setItem(
      'stockdeck.krx.workspace.v1',
      JSON.stringify({
        current: 'tab-company',
        layout: { kind: 'group', tabs: ['tab-company'], active: 'tab-company' },
        panels: { 'tab-company': { kind: 'company', stock: '005930', section: '지표 추이' } },
        theme: 'light',
        maximized: false,
      }),
    )
    localStorage.setItem('stockdeck.krx.company.indicators', '["price"]')
    window.EventSource = class {
      close() {}
    }
  })
  const calls = []
  const pending = Promise.withResolvers()
  t.after(() => pending.resolve())
  await page.route('**/api/v1/stocks/005930/flows?*', async (route) => {
    calls.push(new URL(route.request().url()).searchParams)
    if (calls.length === 1)
      return route.fulfill({ status: 503, json: { message: '모의 수급 오류' } })
    const partial = calls.length === 2
    if (partial) await pending.promise
    return route.fulfill({
      json: {
        records: [{ time: latest, foreignRate: 0, institute: 0 }],
        warnings: partial ? ['신용 · 일부 조회 실패'] : [],
        failedKinds: partial ? ['credit'] : [],
        investors: { unit: 'SHARES', records: [] },
      },
    })
  })
  await page.goto(root)
  const trends = page.locator('.indicators')
  await trends.locator('.ind-date').waitFor()
  const group = trends.getByLabel('지표 묶음')
  assert.equal(await group.inputValue(), '직접 선택')
  await group.selectOption('성장성')
  assert.equal(calls.length, 0)
  await group.selectOption('핵심 지표')
  await trends.getByText(/모의 수급 오류/).waitFor()
  assert.deepEqual(
    calls.map((q) => [q.get('kinds'), Number(q.get('oldest')), Number(q.get('latest'))]),
    [['credit,investor', start, latest]],
  )
  const metric = trends.locator('.ind-grid').filter({ hasText: '신용잔고율' })
  await metric.getByText('조회 실패').waitFor()
  await trends.getByRole('alert').filter({ hasText: '모의 수급 오류' }).getByRole('button').click()
  await metric.getByText('조회 중…').waitFor()
  pending.resolve()
  await trends.locator('.ind-grid').filter({ hasText: '기관 누적' }).getByText('0주').waitFor()
  await metric.getByText('조회 실패').waitFor()
  await trends.getByRole('button', { name: '수급 다시 시도' }).click()
  await metric.getByText('선택 기간 미제공').waitFor()
  assert.equal(await trends.getByText(/신용 · 일부 조회 실패/).count(), 0)
  await group.selectOption('성장성')
  assert.equal(await trends.getByText(/모의 수급 오류/).count(), 0)
  assert.equal(calls.length, 3)
})

test('과거 이력을 기다리는 동안 최근 봉을 먼저 보여주고 저장한 구간을 유지한다', async (t) => {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  page.setDefaultTimeout(6000)
  const pending = Promise.withResolvers()
  t.after(async () => {
    pending.resolve()
    await page.close()
  })
  await connectToss(page)
  const { initialWorkspace } = await import('../src/workspace/state.ts')
  const { serialize } = await import('../src/workspace/storage.ts')
  const state = initialWorkspace()
  state.panels['tab-chart'].offset = 25
  state.panels['tab-chart'].display = { ...state.panels['tab-chart'].display, adjusted: true }
  state.panels['tab-chart'].compare = { codes: [], anchor: start }
  await page.addInitScript((raw) => {
    localStorage.setItem('stockdeck.krx.workspace.v1', raw)
    window.EventSource = class {
      close() {}
    }
  }, serialize(state))
  const today = tradingDay(Date.now())
  const bars = Array.from({ length: 1000 }, (_, i) => ({
    ...daily[i % 240],
    time: today - (999 - i) * dayMs,
  }))
  const requests = []
  await page.route('**/api/v1/series/005930?*', async (route) => {
    const query = new URL(route.request().url()).searchParams
    const first = Number(query.get('oldest')),
      last = Number(query.get('latest'))
    requests.push([first, last])
    if (!first) await pending.promise
    return route.fulfill({ json: bars.filter((b) => first <= b.time && b.time <= last) })
  })
  await page.goto(root)
  const preview = page.locator('.price-preview')
  await preview.getByText(/전체 이력/).waitFor()
  const period = await preview.locator('.chart-legend div').last().textContent()
  assert.equal(await page.getByRole('button', { name: '현재 구간 백테스트' }).count(), 0)
  pending.resolve()
  await page.getByRole('button', { name: '현재 구간 백테스트' }).waitFor()
  assert.equal(await page.locator('.chart-range').textContent(), period)
  assert.deepEqual(requests, [
    [today - 364 * dayMs, today],
    [0, today - 365 * dayMs],
  ])
  const chart = await page.evaluate(() => {
    window.dispatchEvent(new Event('pagehide'))
    return JSON.parse(localStorage.getItem('stockdeck.krx.workspace.v1')).panels['tab-chart']
  })
  assert.equal(chart.offset, 25)
  assert.equal(chart.compare.anchor, start)
})

test('통합 일봉 묶음은 종목별 캐시와 오류를 구분하고 필요한 선행 봉을 포함한다', async () => {
  const query = (payload) =>
    fetch(root + 'api/v1/series/daily', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(payload),
    })
  const request = {
    codes: ['005930', '000003'],
    adjusted: true,
    from: daily[120].time,
    latest,
    warmup: 60,
  }
  const [stock, missing] = await (await query(request)).json()
  assert.deepEqual(
    stock.bars.map((b) => b.time),
    daily.slice(60).map((b) => b.time),
  )
  assert.equal(missing.code, '000003')
  assert.match(missing.error, /인증키/)
  const [all] = await (await query({ ...request, codes: ['005930'], warmup: null })).json()
  assert.equal(seriesChecksum(all.bars), seriesChecksum(daily))
  assert.equal((await query({ ...request, codes: ['005930', '005930'] })).status, 400)
})

test('일괄 검사는 기준 종목을 재사용하고 비교 종목들의 통합 일봉을 한 묶음으로 조회한다', async (t) => {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  t.after(() => page.close())
  page.setDefaultTimeout(8000)
  await connectToss(page)
  await page.addInitScript(() => {
    window.EventSource = class {
      close() {}
    }
  })
  const batches = [],
    extra = []
  await page.route('**/api/v1/series/daily', (route) => {
    const payload = route.request().postDataJSON()
    batches.push(payload)
    return route.fulfill({ json: payload.codes.map((code) => ({ code, bars: daily })) })
  })
  await page.goto(root)
  const button = (name) => page.getByRole('button', { name, exact: true })
  await button('현재 구간 백테스트').click()
  await button('전략 실험실').click()
  await button('일괄 검사').click()
  page.on('request', (r) => {
    if (r.url().includes('/series/')) extra.push(r.url())
  })
  await button('일괄 검사 실행').click()
  await page.locator('.lab-results tbody tr').first().waitFor()
  assert.equal(await page.locator('.lab-results tbody tr').count(), 3)
  assert.equal(extra.length, 1)
  assert.equal(batches.length, 1)
  assert.deepEqual(batches[0].codes.toSorted(), ['000003', '01999K'])
  assert.equal(batches[0].warmup, null)
  assert.equal(batches[0].from, daily[120].time)
  assert.equal(batches[0].latest, latest)
})

test('기본 분할 화면에 첫 지표의 값과 추이가 보이고 지표 창을 바로 확대할 수 있다', async (t) => {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } })
  page.setDefaultTimeout(5000)
  t.after(() => page.close())
  await page.goto(root)
  await page.getByRole('tab', { name: '지표 추이', exact: true }).click()
  const panel = page.locator('.company-panel')
  await panel.locator('.ind-events button').first().waitFor()
  const metric = panel.locator('.ind-grid').first()
  await metric.locator('.ind-plot svg path[stroke-linecap]').first().waitFor()
  assert.match(await metric.locator('strong').innerText(), /[0-9]/)
  for (const [width, height] of [
    [1280, 720],
    [1366, 768],
    [1440, 900],
    [1024, 768],
  ]) {
    await page.setViewportSize({ width, height })
    await page.waitForFunction(() => {
      const scroll = document.querySelector('.company-scroll')
      const grid = scroll.querySelector('.ind-grid').getBoundingClientRect()
      const top = scroll.querySelector('.ind-header').getBoundingClientRect().bottom
      return (
        !scroll.scrollTop &&
        grid.top >= top &&
        grid.bottom <= scroll.getBoundingClientRect().bottom &&
        scroll.scrollWidth <= scroll.clientWidth
      )
    })
  }
  assert.equal(await panel.getByLabel('손익 기준').isVisible(), false)
  await panel.getByRole('button', { name: '지표 추이 확대' }).click()
  await panel.getByLabel('손익 기준').waitFor()
  await page.getByRole('button', { name: '창 복원' }).click()
  await panel.getByRole('button', { name: '지표 설정' }).click()
  await panel.getByLabel('손익 기준').waitFor()
})

test('지표가 첫 화면이어도 잘린 최근 공시를 채우고 휴장일 접수 공시를 다음 거래일로 연다', async (t) => {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  page.setDefaultTimeout(6000)
  const pending = Promise.withResolvers()
  t.after(async () => {
    pending.resolve()
    await page.close()
  })
  await page.clock.setFixedTime(new Date('2025-10-01T09:00:00+09:00'))
  const rows = Array.from({ length: 101 }, (_, i) => ({
    receipt: String(20250106000000 + i),
    time: latest - i * dayMs,
    title: i === 100 ? '휴일 제출 보고서' : '테스트' + i,
    filer: '공시부',
  }))
  const filing = rows.at(-1)
  const date = (time) => new Date(time).toISOString().slice(0, 10).replaceAll('-', '.')
  await page.route('**/api/v1/stocks/005930/candles*', (r) =>
    r.fulfill({ json: daily.filter((b) => b.time !== filing.time) }),
  )
  await page.route('**/api/v1/stocks/005930/company', async (r) => {
    const json = await (await r.fetch()).json()
    Object.assign(json.data, { filings: rows.slice(0, 100), filingCount: 101 })
    await r.fulfill({ json })
  })
  let requests = 0
  await page.route('**/api/v1/stocks/005930/filings', async (r) => {
    requests++
    await pending.promise
    await r.fulfill({ json: { data: rows, warning: null, updated: 1 } })
  })
  await page.goto(root)
  const tab = (name) => page.getByRole('tab', { name, exact: true })
  await tab('지표 추이').click()
  await page.getByText(/최근 1년 공시 일부만 반영됨/).waitFor()
  pending.resolve()
  await page.locator('.ind-events [title*="휴일 제출 보고서"]').waitFor()
  await tab('공시').click()
  await page.getByLabel('공시 검색').fill(filing.title)
  const actual = date(filing.time + dayMs)
  await page.getByRole('button', { name: filing.title + ' · ' + actual + ' 일봉 열기' }).click()
  await page
    .locator('.target-caption')
    .getByText('공시 접수 ' + date(filing.time) + ' → ' + actual + ' 거래일')
    .waitFor()
  await page.locator('.chart-target').waitFor()
  assert.equal(requests, 1)
})

test('지표 처음·중간·마지막의 공시 축이 추이와 맞고 같은 날 6건을 키보드와 포인터로 각각 확인한다', async (t) => {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  t.after(() => page.close())
  page.setDefaultTimeout(5000)
  const filings = [0, 120, 120, 120, 120, 120, 120, 239].map((index, n) => ({
    time: daily[index].time,
    filer: '테스트',
    title: '공시 ' + n,
    receipt: String(20250101000001 + n),
  }))
  await page.route('**/api/v1/stocks/005930/company', async (r) => {
    const json = await (await r.fetch()).json()
    Object.assign(json.data, { filings, filingCount: filings.length })
    await r.fulfill({ json })
  })
  await page.goto(root)
  await page.getByRole('tab', { name: '지표 추이', exact: true }).click()
  const markers = page.locator('.ind-events button')
  const group = markers.getByText('6', { exact: true })
  await group.waitFor()
  for (const [width, height] of [
    [1440, 900],
    [1024, 768],
  ]) {
    await page.setViewportSize({ width, height })
    const points = await markers.evaluateAll((buttons) => {
      const plot = document.querySelector('.ind-grid .ind-plot').getBoundingClientRect()
      return buttons.map((b) => {
        const box = b.getBoundingClientRect()
        return {
          x: box.left + box.width / 2 - plot.left,
          w: box.width,
          h: box.height,
          plot: plot.width,
        }
      })
    })
    assert.equal(points.length, 3)
    for (const [i, index] of [0, 120, 239].entries()) {
      const pt = points[i]
      assert.ok(Math.abs(pt.x - (index / 239) * pt.plot) < 0.5)
      assert.ok(pt.w >= 24 && pt.h >= 24)
    }
  }
  const list = page.locator('.ind-event-list')
  // 원문을 활성화하되 테스트 중 브라우저 밖으로 요청하지 않는다.
  const selected = await page.evaluateHandle(() => {
    const receipts = []
    document.addEventListener('click', (e) => {
      if (e.target.matches('.ind-event-list a')) {
        e.preventDefault()
        receipts.push(new URL(e.target.href).searchParams.get('rcpNo'))
      }
    })
    return receipts
  })
  await group.click()
  await list.waitFor()
  assert.equal(await list.getByRole('button').count(), 6)
  for (const f of filings.slice(1, 7)) {
    const link = list.getByRole('link', { name: f.title + ' 원문 열기' })
    assert.ok((await link.getAttribute('href')).endsWith(f.receipt))
    await link.click()
  }
  await page.keyboard.press('Escape')
  await list.waitFor({ state: 'hidden' })
  assert.ok(await group.evaluate((el) => el === document.activeElement))
  await page.keyboard.press('Shift+Tab')
  await page.keyboard.press('Tab')
  await list.waitFor()
  await page.keyboard.press('Enter')
  for (const f of filings.slice(1, 7)) {
    const pin = list.getByRole('button', { name: new RegExp(f.title + ' · ') })
    assert.ok(await pin.evaluate((el) => el === document.activeElement))
    await page.keyboard.press('Tab')
    assert.equal(await page.locator(':focus').getAttribute('aria-label'), f.title + ' 원문 열기')
    await page.keyboard.press('Enter')
    if (f !== filings[6]) await page.keyboard.press('Tab')
  }
  const receipts = filings.slice(1, 7).map((f) => f.receipt)
  assert.deepEqual(await selected.jsonValue(), [...receipts, ...receipts])
  await page.keyboard.press('Escape')
  await list.waitFor({ state: 'hidden' })
  await group.click()
  await list.getByRole('button', { name: /공시 6 · / }).click()
  const actual = new Date(filings[1].time).toISOString().slice(0, 10).replaceAll('-', '.')
  assert.equal(await page.locator('.ind-date b').textContent(), actual)
  await list.waitFor({ state: 'hidden' })
})

test('재무 차트는 전체 공시 기간을 표시하고 최신 실적부터 보인다', async (t) => {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } })
  t.after(() => page.close())
  page.setDefaultTimeout(5000)
  await page.route('**/api/v1/stocks/005930/financials', async (r) => {
    const json = await (await r.fetch()).json()
    json.data = Array.from({ length: 20 }, (_, i) => ({
      ...json.data[0],
      year: 2005 + i,
      receipt: 2006 + i + '0331000001',
      sales: 1000 + i,
    }))
    await r.fulfill({ json })
  })
  await page.goto(root)
  await page.getByRole('tab', { name: '재무', exact: true }).click()
  const graph = page.getByRole('region', { name: '매출액 추이' })
  await graph.getByText('2024').waitFor()
  assert.equal(await graph.locator('.financial-column').count(), 20)
  assert.ok(
    await graph.evaluate(
      (el) => el.scrollLeft > 0 && Math.abs(el.scrollWidth - el.clientWidth - el.scrollLeft) < 1,
    ),
  )
  await graph.evaluate((el) => {
    el.scrollLeft = 0
  })
  await graph.getByText('2005').waitFor()
  const first = page.locator('.income-table tbody tr').last()
  assert.match(await first.locator('a').getAttribute('href'), /20060331000001$/)
  await first.getByText('1,000', { exact: true }).waitFor()
  await graph.getByRole('button', { name: /2005년 · 연결/ }).click()
  const selected = page.getByLabel('비교할 실적')
  assert.equal(await selected.inputValue(), '2005년')
  assert.equal(await first.getAttribute('aria-current'), 'true')
  await page.keyboard.press('ArrowRight')
  assert.equal(await selected.inputValue(), '2006년')
  await page.keyboard.press('End')
  assert.equal(await selected.inputValue(), '')
  await page.getByRole('button', { name: '영업이익률', exact: true }).click()
  const margins = page.getByRole('region', { name: '영업이익률 추이' })
  await margins
    .getByRole('button', { name: /2024년 · 연결 · 영업이익률 18.96%/ })
    .press('ArrowLeft')
  assert.equal(await selected.inputValue(), '2023년')
  await page.getByRole('button', { name: '실적 변화 보기' }).click()
  assert.ok(
    await selected.evaluate(
      (el) =>
        el === document.activeElement &&
        el.getBoundingClientRect().top >=
          document.querySelector('.company-nav').getBoundingClientRect().bottom,
    ),
  )
})

test('손익 막대는 공통 0선에서 부호대로 뻗고 0과 미공시는 막대를 그리지 않는다', async (t) => {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } })
  t.after(() => page.close())
  page.setDefaultTimeout(5000)
  const profit = [-114900, 0, null, 229800]
  await page.route('**/api/v1/stocks/005930/financials', async (r) => {
    const json = await (await r.fetch()).json()
    json.data = profit.map((value, i) => ({
      ...json.data[0],
      year: 2021 + i,
      profit: value,
      net: -10 * (i + 1),
    }))
    await r.fulfill({ json })
  })
  await page.goto(root)
  const company = page.locator('.company-panel')
  await company.getByRole('tab', { name: '재무', exact: true }).click()
  const plots = company.locator('.financial-plot')
  await plots.nth(3).waitFor()
  const check = async (metric) => {
    await company.getByRole('button', { name: metric, exact: true }).click()
    return plots.evaluateAll((els) =>
      els.map((el) => {
        const plot = el.getBoundingClientRect()
        const zero = el.querySelector('.financial-zero').getBoundingClientRect().top
        const bar = el.querySelector('i')?.getBoundingClientRect()
        const label = el.querySelector('small').getBoundingClientRect()
        return {
          zero,
          top: plot.top,
          bottom: plot.bottom,
          barTop: bar?.top,
          barBottom: bar?.bottom,
          barHeight: bar?.height,
          text: el.innerText,
          labelTop: label.top,
          labelBottom: label.bottom,
        }
      }),
    )
  }
  const positive = await check('매출액')
  assert.ok(positive.every((x) => x.zero === x.bottom && x.barBottom === x.zero))
  const negative = await check('순이익')
  assert.ok(
    negative.every(
      (x) =>
        x.zero === x.top &&
        x.barTop === x.zero &&
        x.barBottom > x.zero &&
        x.labelTop >= x.barBottom,
    ),
  )
  const mixed = await check('영업이익')
  const [loss, zero, missing, gain] = mixed
  assert.ok(mixed.every((x) => x.zero === loss.zero))
  assert.deepEqual(
    mixed.map((x) => x.text),
    ['-114,900', '0', '—', '229,800'],
  )
  assert.ok(loss.barTop === loss.zero && loss.barBottom > loss.zero)
  assert.ok(Math.abs(gain.barBottom - gain.zero) < 0.1 && gain.labelBottom <= gain.barTop)
  assert.ok(Math.abs(gain.barHeight - 2 * loss.barHeight) < 0.1)
  assert.equal(zero.barHeight, undefined)
  assert.equal(missing.barHeight, undefined)
})

test('좁은 재무 표에서 영업이익률을 유지하고 넘칠 때만 보고서 열 고정과 가로 이동을 안내한다', async (t) => {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } })
  t.after(() => page.close())
  page.setDefaultTimeout(5000)
  await page.route('**/api/v1/stocks/005930/financials', async (r) => {
    const json = await (await r.fetch()).json()
    Object.assign(json.data[0], { sales: 3208100, profit: -114900, net: -104600, margin: -3.96 })
    await r.fulfill({ json })
  })
  await page.goto(root)
  await page.getByRole('tab', { name: '재무', exact: true }).click()
  const area = page.getByRole('region', { name: '보고서별 실적' })
  await area.waitFor()
  for (const width of [346, 390, 410, 411]) {
    await page.setViewportSize({ width, height: 840 })
    await area.getByRole('columnheader', { name: '영업이익률' }).waitFor()
    await area.getByText('-3.96%').waitFor()
    assert.equal(await area.getByRole('columnheader').count(), 5)
    assert.equal(await area.getByRole('cell').count(), 5)
    assert.ok(await area.evaluate((el) => el.clientWidth >= el.scrollWidth))
    assert.equal(await page.locator('.income-hint').count(), 0)
  }
  await page.setViewportSize({ width: 240, height: 840 })
  await page.locator('.income-hint').waitFor()
  assert.equal(await area.getAttribute('tabindex'), '0')
  const before = await area.getByRole('link').boundingBox()
  await area.evaluate((el) => {
    el.scrollLeft = el.scrollWidth
  })
  assert.ok(await area.evaluate((el) => el.scrollLeft > 0))
  const after = await area.getByRole('link').boundingBox()
  assert.ok(Math.abs(before.x - after.x) < 1)
  await page.setViewportSize({ width: 411, height: 840 })
  await page.locator('.income-hint').waitFor({ state: 'detached' })
})

test('첫 수집은 확인한 날짜 수와 저장 거래일을 나눠 표시하고 중지·재시도·첫 종목을 반영한다', async (t) => {
  const p = await browser.newPage({ viewport: { width: 390, height: 844 } })
  t.after(() => p.close())
  p.setDefaultTimeout(5000)
  await p.clock.install()
  const sync = { running: true, total: 0, completed: 0, days: 49, stopped: false, error: null }
  let ready = false,
    retries = 0
  await p.route('**/api/v1/market', (r) =>
    ready
      ? r.continue()
      : r.fulfill({
          json: {
            status: { oldest: null, latest: null, sessions: 0, sync },
            listings: [],
            archive: [],
          },
        }),
  )
  await p.route('**/api/v1/sync', async (r) => {
    assert.equal(r.request().method(), 'POST')
    retries++
    await r.fulfill({ status: 202 })
  })
  await p.goto(root)
  const status = p.getByRole('status')
  await status.getByText(/준비하고 있어요/).waitFor()
  const demo = p.getByRole('link', { name: '예시 데이터로 열기' })
  assert.equal(await demo.getAttribute('href'), '?demo=1')
  assert.equal(await p.getByRole('progressbar').count(), 0)
  sync.total = 35
  sync.completed = 12
  sync.date = Date.UTC(2025, 2, 21)
  await p.clock.fastForward(1600)
  await status.getByText(/수집 대상 날짜 12\/35 확인/).waitFor()
  await status.getByText(/2025.03.21/).waitFor()
  await p.getByText(/저장된 거래일 0일/).waitFor()
  assert.equal(await p.getByRole('progressbar').getAttribute('value'), '12')
  assert.equal(await p.getByRole('progressbar').getAttribute('max'), '35')
  assert.equal(await p.locator('canvas').count(), 0)
  sync.stopped = true
  await p.clock.fastForward(1600)
  await status.getByText(/중지하고 있어요/).waitFor()
  sync.running = false
  await p.clock.fastForward(1600)
  await p
    .getByRole('alert')
    .getByText(/수집을 중지했어요/)
    .waitFor()
  sync.stopped = false
  sync.error = '수집 실패'
  const retry = p.getByRole('button', { name: '다시 연결' })
  await retry.click()
  await p.getByRole('alert').getByText('2025.03.21 · 수집 실패').waitFor()
  Object.assign(sync, { running: true, error: null, completed: 13 })
  await retry.click()
  await status.getByText(/13\/35 확인/).waitFor()
  ready = true
  await p.clock.fastForward(1600)
  await p.locator('.desk').waitFor()
  assert.equal(await p.locator('.connecting').count(), 0)
  assert.equal(retries, 2)
})

test('수집 중에도 오류를 기다리지 않고 예시 데이터로 열 수 있다', async (t) => {
  const p = await browser.newPage()
  t.after(() => p.close())
  p.setDefaultTimeout(5000)
  await p.route('**/api/v1/market', (r) =>
    r.fulfill({
      json: {
        status: {
          oldest: null,
          latest: null,
          sessions: 0,
          sync: { running: true, total: 35, completed: 12 },
        },
        listings: [],
      },
    }),
  )
  await p.goto(root)
  await p.getByText(/12\/35 확인/).waitFor()
  await p.getByRole('link', { name: '예시 데이터로 열기' }).click()
  await p.getByText('목데이터', { exact: false }).waitFor()
})

test('시장 한눈에는 미거래를 빼고 분포·시장·초성 조건으로 좁혀 회사정보를 연다', async (t) => {
  const p = await browser.newPage()
  t.after(() => p.close())
  p.setDefaultTimeout(4500)
  await p.route('**/api/v1/market', async (route) => {
    const json = await (await route.fetch()).json()
    for (const s of json.listings) s.rate = s.code === '005930' ? 2 : s.code === '01999K' ? -5 : 0
    await route.fulfill({ json })
  })
  await p.goto(root)
  await p.getByRole('button', { name: '시장 한눈에', exact: true }).click()
  const board = p.getByRole('dialog', { name: '시장 한눈에' })
  await board.locator('.board-breadth').getByText('50.0%', { exact: true }).waitFor()
  await board.getByText(/미거래 1종목 제외/).waitFor()
  await board.getByRole('button', { name: '−5% 이하 · 1종목' }).click()
  assert.equal(await board.locator('tbody tr').count(), 1)
  await board.getByLabel('시장 목록 검색').fill('ㅅㅅ')
  await board.getByText('조건에 맞는 종목이 없어요.').waitFor()
  await board.getByLabel('등락률 필터 해제').click()
  await board.getByText('삼성전자', { exact: true }).waitFor()
  await board.getByLabel('시장 목록 검색').clear()
  await board.getByRole('button', { name: 'KOSDAQ', exact: true }).click()
  await board.locator('.board-breadth').getByText('0.0%', { exact: true }).waitFor()
  await p.setViewportSize({ width: 375, height: 800 })
  assert.ok(await board.evaluate((n) => n.scrollWidth <= n.clientWidth))
  await board.getByRole('button', { name: '최근 흐름' }).click()
  const cursor = board.getByRole('slider', { name: '시장 추이 날짜' })
  await cursor.press('Home')
  assert.equal(await cursor.inputValue(), '0')
  await board.getByRole('button', { name: '60일' }).click()
  assert.equal(await cursor.inputValue(), '59')
  assert.ok(await board.evaluate((n) => n.scrollWidth <= n.clientWidth))
  await board.getByRole('button', { name: '기간 비교' }).click()
  await board.getByLabel('비교 정렬').selectOption('거래량 배수')
  await board.getByRole('button', { name: '내림차순' }).click()
  await board.getByText('1.05배', { exact: true }).first().waitFor()
  await board.getByLabel('비교 조건').selectOption('거래량 2배 이상')
  await board.getByText('조건에 맞는 종목이 없어요.').waitFor()
  await board.getByLabel('비교 조건').selectOption('모든 종목')
  await board.getByText('테스트기업', { exact: true }).click()
  await board.waitFor({ state: 'hidden' })
  await p.locator('.company-price').filter({ hasText: '테스트기업' }).first().waitFor()
  const relative = p
    .locator('.company-panel')
    .filter({ hasText: '테스트기업' })
    .locator('.relative-performance')
    .first()
  await relative.getByText('기준일과 비교 종목 수').click()
  await relative.getByText(/5일 · .* 대비 · 1종목/).waitFor()
})

test('재무 변화는 회계 기준이 다른 보고서를 제외하고 같은 분기와 직전 분기를 구분한다', async (t) => {
  const page = await browser.newPage()
  t.after(() => page.close())
  page.setDefaultTimeout(5000)
  await page.route('**/api/v1/stocks/005930/quarters', async (route) => {
    const json = await (await route.fetch()).json()
    json.data.push({ ...json.data[0], year: 2025, quarter: 1, profit: -20, consolidated: true })
    json.data[3].consolidated = false
    await route.fulfill({ json })
  })
  await page.goto(root)
  await page.getByRole('tab', { name: '재무', exact: true }).click()
  await page.getByRole('button', { name: '분기', exact: true }).click()
  const summary = page.getByRole('region', { name: '실적 변화' })
  await summary.getByText('적자 전환').waitFor()
  assert.equal(await summary.getByRole('link').count(), 2)
  await summary.getByRole('button', { name: '직전 분기' }).click()
  await summary.getByText(/연결·별도 기준이 달라/).waitFor()
  assert.equal(await summary.getByRole('link').count(), 0)
  await summary.getByLabel('비교할 실적').selectOption('2024년 3분기')
  await summary.getByText('+50.0%').waitFor()
})

test('현금흐름은 좌우로 유입과 유출을 구분하고 유형자산 취득만 차감한다', async (t) => {
  const page = await browser.newPage()
  t.after(() => page.close())
  page.setDefaultTimeout(5000)
  await page.route('**/api/v1/stocks/005930/financials', async (route) => {
    const json = await (await route.fetch()).json()
    json.data[0].details = {
      operating: 853151.48,
      investing: -685122.06,
      financing: -134780.4,
      capex: 475221.79,
      assets: 5669421.1,
      equity: 4363203.37,
      liabilities: 1306217.73,
    }
    await route.fulfill({ json })
  })
  await page.goto(root)
  await page.getByRole('tab', { name: '재무', exact: true }).click()
  await page.getByText('2024년 현금흐름과 재무상태').click()
  const details = page.locator('.annual-details')
  await details.getByText('377,929.69억').waitFor()
  await details.getByText('29.9%').waitFor()
  assert.deepEqual(
    await details
      .locator('.annual-flow i i')
      .evaluateAll((bars) => bars.map((b) => b.style.left === '50%')),
    [true, false, false],
  )
  for (const width of [1280, 390, 320]) {
    await page.setViewportSize({ width, height: 800 })
    assert.ok(await details.evaluate((el) => el.clientWidth >= el.scrollWidth))
    assert.ok(
      await details
        .locator('dd')
        .evaluateAll((nodes) =>
          nodes.every(
            (n) => n.scrollHeight <= Number.parseFloat(getComputedStyle(n).lineHeight) + 1,
          ),
        ),
    )
  }
})

test('관심 종목은 회사·시장·차트가 공유하며 재접속과 예시 모드, 미거래 종목을 구분한다', async (t) => {
  const page = await browser.newPage({ viewport: { width: 1536, height: 920 } })
  t.after(() => page.close())
  page.setDefaultTimeout(5000)
  await page.goto(root)
  await page.evaluate(() =>
    localStorage.setItem(
      'stockdeck.krx.watchlist',
      JSON.stringify(['000003', '000003', '999999', null, 7, 'invalid']),
    ),
  )
  await page.reload()
  await page.locator('.company-tools .watch-star').click()
  await page
    .locator('.chart-tools')
    .getByRole('button', { name: '삼성전자 관심 종목 해제' })
    .waitFor()
  await page.reload()
  const open = () => page.getByRole('button', { name: '시장 한눈에', exact: true }).click()
  await open()
  const board = page.getByRole('dialog', { name: '시장 한눈에' })
  await board.getByLabel('관심 종목만 보기').click()
  await board.getByText(/거래 기록이 없는 관심 종목 2개/).click()
  await board.getByLabel('999999 관심 종목 해제').click()
  await board.getByText(/거래 기록이 없는 관심 종목 1개/).waitFor()
  assert.equal(await board.locator('tbody tr').count(), 1)
  await board.getByLabel('삼성전자 관심 종목 해제').click()
  assert.equal(await board.locator('tbody tr').count(), 0)
  await page.keyboard.press('Escape')
  await page
    .locator('.company-tools')
    .getByRole('button', { name: '삼성전자 관심 종목 추가' })
    .waitFor()
  await page.goto(root + '?demo=1')
  await open()
  await board.getByLabel('관심 종목만 보기').click()
  await board.getByText(/시장 목록의 별표/).waitFor()
  assert.deepEqual(
    await page.evaluate(() => JSON.parse(localStorage.getItem('stockdeck.krx.watchlist'))),
    ['000003'],
  )
})

test('시장 검색 조건을 바꿔도 비교 선택을 유지하며 첫 종목의 일봉 차트를 연다', async (t) => {
  const page = await browser.newPage({ viewport: { width: 1500, height: 860 } })
  t.after(() => page.close())
  page.setDefaultTimeout(5000)
  await page.goto(root)
  await page.getByLabel('시장 한눈에', { exact: true }).click()
  const board = page.getByRole('dialog')
  await board.getByLabel('테스트기업 관심 종목 추가').click()
  await board.getByRole('button', { name: '종목 비교' }).click()
  await board.getByLabel('삼성전자 비교 선택').check()
  const open = board.getByRole('button', { name: /비교 차트 열기/ })
  assert.ok(await open.isDisabled())
  await board.getByLabel('시장 목록 검색').fill('테스트')
  await board.getByLabel('테스트기업 비교 선택').check()
  await open.click()
  await page.locator('.quick-compare[aria-pressed=true]').first().click()
  const compare = page.getByRole('dialog', { name: '삼성전자 종목 비교' })
  await compare.locator('.compare-table tbody button').first().waitFor()
  await compare.getByRole('button', { name: '관심 종목만 보기' }).click()
  assert.equal(await compare.locator('.compare-picks button').count(), 1)
  assert.equal(await compare.locator('.compare-picks button').getAttribute('aria-pressed'), 'true')
})

test('과거 시장은 당시 종목과 기준일을 유지하고 해당 일봉에만 강조선을 표시한다', async (t) => {
  const page = await browser.newPage({ viewport: { width: 375, height: 810 } })
  t.after(() => page.close())
  page.setDefaultTimeout(5000)
  const iso = (time) => new Date(time).toISOString().slice(0, 10)
  const date = (time) => iso(time).replaceAll('-', '.')
  const prior = start + 25 * dayMs
  const holiday = prior - dayMs
  await page.route('**/api/v1/market/sessions', async (r) => {
    const json = await (await r.fetch()).json()
    await r.fulfill({ json: json.map((v) => (v.time === holiday ? { ...v, count: 0 } : v)) })
  })
  let fail = true
  await page.route('**/api/v1/market/day/' + prior, async (r) => {
    if (fail) {
      fail = false
      return r.fulfill({ status: 503, json: { message: '과거 시세 오류' } })
    }
    const json = await (await r.fetch()).json()
    for (const s of json) if (s.code === '005930') s.name = '당시종목'
    await r.fulfill({ json })
  })
  await page.goto(root)
  const open = () => page.getByRole('button', { name: '시장 한눈에', exact: true }).click()
  await open()
  const board = page.getByRole('dialog', { name: '시장 한눈에' })
  const pick = board.getByLabel('시장 기준일')
  await board.getByLabel('이전 거래일').click()
  await board.getByText(new RegExp('과거 시장 · ' + date(latest - dayMs))).waitFor()
  await board.getByLabel('다음 거래일').click()
  await board.getByRole('button', { name: '최근 흐름' }).click()
  await board.getByRole('slider', { name: '시장 추이 날짜' }).press('Home')
  await board.getByRole('button', { name: '이 날짜 종목 보기' }).click()
  await board.locator('.past-day').waitFor()
  assert.equal(await pick.inputValue(), iso(latest - 19 * dayMs))
  await pick.fill(iso(prior))
  await board.getByRole('alert').waitFor()
  assert.equal(await board.locator('tbody tr').count(), 0)
  await board.getByRole('button', { name: '다시 시도' }).click()
  await board.getByText('당시종목', { exact: true }).waitFor()
  assert.ok(await board.evaluate((n) => n.scrollWidth <= n.clientWidth))
  await pick.fill(iso(holiday))
  await board.getByText(/저장된 거래일이 없어/).waitFor()
  await board.getByRole('button', { name: '입력 취소' }).click()
  assert.equal(await pick.inputValue(), iso(prior))
  await board.getByRole('button', { name: '기간 비교' }).click()
  await board.getByText(new RegExp('5일 전 ' + date(prior - 5 * dayMs))).waitFor()
  await board.getByLabel('당시종목 차트 열기').click()
  await page
    .locator('.target-caption')
    .getByText('시장 기준일 ' + date(prior))
    .waitFor()
  await page.locator('.chart-target').first().waitFor()
  await open()
  assert.equal(await pick.inputValue(), iso(latest))
  await board.getByText('삼성전자', { exact: true }).waitFor()
  assert.equal(await board.getByText('당시종목', { exact: true }).count(), 0)
})

test('개요의 가격 범위는 일봉 수와 고가·저가 기록일을 보여주고 해당 날짜로 이동한다', async (t) => {
  const page = await browser.newPage()
  t.after(() => page.close())
  page.setDefaultTimeout(5000)
  await page.goto(root)
  const range = page.getByRole('region', { name: '가격 범위' }).first()
  await range.getByText(/240개 일봉 · 저장된 구간만 표시/).waitFor()
  await range.getByRole('button', { name: '20일', exact: true }).click()
  await range.getByText(/20개 일봉/).waitFor()
  const high = daily.slice(-20).reduce((a, b) => (a.high > b.high ? a : b))
  const date = new Date(high.time).toISOString().slice(0, 10).replaceAll('-', '.')
  await range.getByLabel('고가 일봉 열기 ' + date).click()
  await page
    .locator('.target-caption')
    .getByText('구간 고가 ' + date)
    .waitFor()
  await page.locator('.chart-target').first().waitFor()
})

test('등락 기준가 변경이 기간 순위에 반영되고 회사정보에서 원주가 차이를 확인한다', async (t) => {
  const p = await browser.newPage()
  t.after(() => p.close())
  p.setDefaultTimeout(5000)
  await p.route('**/api/v1/market/context?*', async (r) => {
    const json = await (await r.fetch()).json()
    const activity = json.activity['005930']
    assert.ok(Number.isFinite(activity.changes[20]))
    activity.rebase = { time: latest - dayMs, previous: 100, base: 1000 }
    activity.changes[20] = 10
    activity.meanVolume = null
    await r.fulfill({ json })
  })
  await p.goto(root)
  const note = p.locator('.relative-detail .rebase-note')
  await note.getByText(/기준가 변경/).click()
  await note.getByText(/20일 · 일별 누적 \+10.00% · 원주가 단순 비교/).waitFor()
  await p.getByLabel('시장 한눈에', { exact: true }).click()
  const board = p.getByRole('dialog', { name: '시장 한눈에' })
  await board.getByRole('button', { name: '기간 비교' }).click()
  await board.getByLabel('비교 조건').selectOption('기준가 변경 이력')
  await board
    .locator('tbody')
    .getByText(/기준가 변경/)
    .waitFor()
  assert.equal(await board.locator('tbody tr').count(), 1)
  await board.getByText('20일 등락률 계산 가능 1/1종목', { exact: false }).waitFor()
  await board.getByRole('cell', { name: '+10.00%', exact: true }).waitFor()
})

test('시장 CSV는 화면에 적용한 시장·검색 조건과 비교 지표를 내보낸다', async (t) => {
  const p = await browser.newPage()
  t.after(() => p.close())
  p.setDefaultTimeout(5000)
  await p.goto(root)
  await p.getByLabel('시장 한눈에', { exact: true }).click()
  const d = p.getByRole('dialog', { name: '시장 한눈에' })
  await d.getByRole('button', { name: '기간 비교' }).click()
  await d.getByLabel('시장 목록 검색').fill('ㅅㅅ')
  const save = d.getByLabel('시장 목록 CSV 저장')
  const [file] = await Promise.all([p.waitForEvent('download'), save.click()])
  const csv = await readFile(await file.path(), 'utf8')
  assert.match(file.suggestedFilename(), /기간비교-1종목\.csv$/)
  assert.equal(csv.split('\r\n').length, 2)
  assert.match(csv, /20거래일 누적 등락률/)
  assert.match(csv, /"005930","삼성전자"/)
  assert.doesNotMatch(csv, /테스트기업|거래정지종목/)
  await d.getByRole('button', { name: 'KOSDAQ', exact: true }).click()
  assert.ok(await save.isDisabled())
})

test('KRX 일봉은 전일 대비 기준가로 등락을 표시하고 구간 분석에 단위 변화 경고를 남긴다', async (t) => {
  const p = await browser.newPage()
  t.after(() => p.close())
  p.setDefaultTimeout(5000)
  await p.route('**/api/v1/stocks/005930/candles?*', async (r) => {
    const json = await (await r.fetch()).json()
    assert.equal(json.at(-1).reference, daily.at(-2).close)
    json.at(-1).reference = 10000
    await r.fulfill({ json })
  })
  await p.goto(root)
  const legend = p.locator('.chart-legend')
  await legend.getByText(/등락 기준가 10,000원/).waitFor()
  const expected = ((daily.at(-1).close - 10000) / 100).toFixed(2) + '%'
  await legend.getByText(expected, { exact: true }).waitFor()
  const summary = p.getByRole('button', { name: '화면 구간 분석' })
  assert.match(await summary.innerText(), /기준가 차이 1일/)
  assert.match(await summary.getAttribute('aria-description'), /원주가와 일별 누적 비교/)
  assert.ok((await chartPng(p)).labels.some((title) => title.includes('기준가 차이 1일')))
  await p
    .locator('.company-range')
    .getByText(/등락 기준가가 다른 날이 1개/)
    .waitFor()
  await p.getByRole('button', { name: '현재 구간 백테스트', exact: true }).click()
  const note = p.locator('dialog .basis-alert')
  await note.getByText(/종가가 다른 날 1개/).click()
  await note.getByText(/등락 기준가 10,000원/).waitFor()
  const period = (daily.at(-2).close / daily.at(-120).open) * (daily.at(-1).close / 10000)
  const result = ((period - 1) * 100).toFixed(2) + '%'
  await p.locator('.basis-comparison').getByText(result, { exact: true }).waitFor()
  await p.getByRole('button', { name: '비교 그래프', exact: true }).click()
  const graph = p.getByRole('region', { name: '기준가 비교 그래프' })
  const slider = graph.getByRole('slider', { name: '기준가 비교 날짜' })
  assert.equal(await slider.getAttribute('max'), '119')
  assert.ok((await slider.getAttribute('aria-valuetext')).includes('기준가 연결 ' + result))
  assert.equal(await graph.locator('.period-graph svg line').count(), 1)
  await graph.getByText('하루 등락률', { exact: true }).click()
  assert.ok((await slider.getAttribute('aria-valuetext')).includes('기준가 연결 ' + expected))
  await graph.getByText('고점 대비', { exact: true }).click()
  await slider.press('Home')
  assert.equal(await slider.inputValue(), '0')
  await slider.press('ArrowRight')
  assert.equal(await slider.inputValue(), '1')
  await graph.getByRole('button', { name: '고정 해제' }).click()
  assert.equal(await slider.inputValue(), '119')
  const [file] = await Promise.all([
    p.waitForEvent('download'),
    graph.getByRole('button', { name: '기준가 비교 CSV 저장' }).click(),
  ])
  const rows = (await readFile(await file.path(), 'utf8')).split('\r\n')
  assert.equal(rows.length, 121)
  assert.match(rows.at(-1), /,10000,"예",/)
  assert.ok(Math.abs(Number(rows.at(-1).split(',')[11]) - (period - 1) * 100) < 1e-8)
  await p.getByRole('button', { name: '비교 그래프 접기' }).click()
  await note.getByRole('button', { name: /등락 기준가 변경일로 이동/ }).click()
  const date = new Date(latest).toISOString().slice(0, 10).replaceAll('-', '.')
  await p
    .locator('.target-caption')
    .getByText('등락 기준가 변경 ' + date)
    .waitFor()
})

test('시장 거래일에 유효한 봉이 없으면 날짜를 설명하고 일별 누적값을 비운다', async (t) => {
  const page = await browser.newPage({ viewport: { width: 360, height: 810 } })
  t.after(() => page.close())
  page.setDefaultTimeout(5000)
  await page.route('**/api/v1/stocks/005930/candles?*', async (r) => {
    const json = await (await r.fetch()).json()
    json.splice(-2, 1)
    await r.fulfill({ json })
  })
  await page.goto(root)
  await page.getByRole('button', { name: '화면 구간 분석' }).click()
  const note = page.getByRole('region', { name: '원주가와 일별 누적 비교' })
  await note.getByText(/유효 일봉 없음 1일 · 일별 누적 계산 보류/).click()
  assert.equal(await note.getByRole('button', { name: '비교 그래프' }).count(), 0)
  await note.getByText('—', { exact: true }).waitFor()
  const date = new Date(latest - dayMs).toISOString().slice(0, 10).replaceAll('-', '.')
  await note.getByText(date, { exact: true }).waitFor()
  assert.ok(await note.evaluate((el) => el.scrollWidth <= el.clientWidth))
})

test('월별 시세 달력은 선택한 달의 관측일과 거래대금 단위를 확인하고 해당 일봉으로 이동한다', async (t) => {
  const p = await browser.newPage()
  t.after(() => p.close())
  p.setDefaultTimeout(5000)
  await p.goto(root)
  await p.getByLabel('월별 시세 달력', { exact: true }).click()
  const d = p.getByRole('dialog', { name: '삼성전자 · 월별 시세 달력' })
  const month = d.getByLabel('시세 달력 월 선택')
  await month.selectOption('2025.02')
  await d.getByText(/2025.02.01 – 2025.02.28 · 일봉 28개/).waitFor()
  const data = d.getByLabel('선택일 상세')
  await d.getByRole('button', { name: /2025.02.06 일별 등락률/ }).click()
  await data.getByText('2025.02.06 (목)').waitFor()
  await p.keyboard.press('ArrowDown')
  await data.getByText('2025.02.13 (목)').waitFor()
  await d.locator('.calendar-days button:focus[aria-pressed=true]').waitFor()
  await p.keyboard.press('ArrowUp')
  await data.getByText('2025.02.06 (목)').waitFor()
  await d.getByLabel('거래대금 원 단위로 보기').click()
  const selected = daily[31]
  await data
    .getByText((selected.close * selected.volume).toLocaleString('ko-KR') + '원', { exact: true })
    .waitFor()
  await d.getByLabel('이전 월').click()
  assert.equal(await month.inputValue(), '2025.01')
  await d.getByLabel('다음 월').click()
  assert.equal(await month.inputValue(), '2025.02')
  await d.getByRole('button', { name: /2025.02.06 일별 등락률/ }).click()
  await d.getByRole('button', { name: '이 날짜 일봉 열기' }).click()
  await p.locator('.target-caption').getByText('시장 기준일 2025.02.06').waitFor()
  await p.locator('.chart-target').first().waitFor()
})

test('좁은 창에서 일봉이 누락된 월은 비어 있는 날짜를 설명하고 차트 열기를 제공하지 않는다', async (t) => {
  const p = await browser.newPage({ viewport: { width: 360, height: 760 } })
  t.after(() => p.close())
  p.setDefaultTimeout(5000)
  await p.route('**/api/v1/stocks/005930/candles?*', async (r) => {
    const json = await (await r.fetch()).json()
    await r.fulfill({ json: json.slice(0, -1) })
  })
  await p.goto(root)
  await p.getByLabel('시장 한눈에', { exact: true }).click()
  await p.locator('dialog').getByText('삼성전자', { exact: true }).click()
  await p.getByLabel('월별 시세 달력', { exact: true }).click()
  const d = p.getByRole('dialog', { name: '삼성전자 · 월별 시세 달력' })
  await d.getByText(/이 종목의 유효한 일봉이 없어요/).waitFor()
  assert.equal(await d.locator('.calendar-summary strong').innerText(), '—')
  assert.equal(await d.getByText('이 날짜 일봉 열기').count(), 0)
  assert.ok(await d.evaluate((n) => n.scrollWidth <= n.clientWidth))
})

test('첫 화면의 시장별 상승 비율은 미거래 종목을 제외하고 해당 시장으로 바로 연결한다', async (t) => {
  const p = await browser.newPage({ viewport: { width: 1340, height: 820 } })
  t.after(() => p.close())
  p.setDefaultTimeout(5000)
  await p.route('**/api/v1/market', async (r) => {
    const json = await (await r.fetch()).json()
    for (const s of json.listings) s.rate = s.code === '01999K' ? -3 : 1
    await r.fulfill({ json })
  })
  await p.goto(root)
  const summary = p.getByRole('group', { name: '시장별 상승 종목 비율' })
  await summary.getByRole('button', { name: /KOSPI 상승 종목 비율 100.0%/ }).waitFor()
  await summary.getByRole('button', { name: /KOSDAQ 상승 종목 비율 0.0%/ }).click()
  const d = p.getByRole('dialog', { name: '시장 한눈에' })
  assert.equal(
    await d.getByRole('button', { name: 'KOSDAQ', exact: true }).getAttribute('aria-pressed'),
    'true',
  )
  assert.equal(await d.locator('tbody tr').count(), 1)
  await d.locator('tbody').getByText('테스트기업', { exact: true }).waitFor()
  await p.keyboard.press('Escape')
  for (const width of [1032, 1024, 762, 540, 375]) {
    await p.setViewportSize({ width, height: 800 })
    assert.ok(await p.locator('.topbar').evaluate((n) => n.scrollWidth <= n.clientWidth))
  }
  assert.ok(await summary.isHidden())
})

test('시장 목록 조건을 한 번에 초기화해도 기준일과 비교 선택은 보존한다', async (t) => {
  const p = await browser.newPage()
  t.after(() => p.close())
  p.setDefaultTimeout(5500)
  await p.goto(root)
  await p.getByLabel('시장 한눈에', { exact: true }).click()
  const d = p.getByRole('dialog', { name: '시장 한눈에' })
  await d.getByLabel('이전 거래일').click()
  await d.locator('.past-day').waitFor()
  const date = await d.getByLabel('시장 기준일').inputValue()
  await d.getByRole('button', { name: '종목 비교', exact: true }).click()
  await d.getByLabel('삼성전자 비교 선택').check()
  await d.getByRole('button', { name: '기간 비교', exact: true }).click()
  await d.getByLabel('시장 목록 검색').fill('공란')
  await d.getByLabel('비교 조건').selectOption('거래량 2배 이상')
  await d.getByRole('button', { name: '조건 초기화' }).click()
  await d.getByText('테스트기업', { exact: true }).waitFor()
  assert.equal(await d.getByLabel('시장 목록 검색').inputValue(), '')
  assert.equal(await d.getByLabel('비교 조건').inputValue(), '모든 종목')
  assert.equal(await d.getByLabel('시장 기준일').inputValue(), date)
  assert.ok(await d.getByLabel('삼성전자 비교 선택').isChecked())
})

test('시총별 비교는 당시 금액으로 구간을 나누며 등락률 구간과 교차해서 찾을 수 있다', async (t) => {
  const p = await browser.newPage()
  t.after(() => p.close())
  p.setDefaultTimeout(5500)
  await p.route('**/api/v1/market', async (r) => {
    const json = await (await r.fetch()).json()
    for (const s of json.listings) {
      s.capitalization = s.code === '005930' ? 100000 : 9500
      s.rate = s.code === '005930' ? 3 : -4
    }
    await r.fulfill({ json })
  })
  await p.goto(root)
  await p.getByLabel('시장 한눈에', { exact: true }).click()
  const d = p.getByRole('dialog', { name: '시장 한눈에' })
  await d.getByRole('button', { name: '시총별' }).click()
  await d.getByRole('button', { name: /10조 이상 · 1종목 · 상승 비율 100/ }).click()
  assert.equal(await d.locator('tbody tr').count(), 1)
  await d.getByText('삼성전자', { exact: true }).waitFor()
  await p.setViewportSize({ width: 360, height: 800 })
  assert.ok(await d.evaluate((n) => n.scrollWidth <= n.clientWidth))
  await d.getByRole('button', { name: '등락 분포', exact: true }).click()
  await d.getByRole('button', { name: /−5% 초과 −2% 이하 · 1종목/ }).click()
  await d.getByText('조건에 맞는 종목이 없어요.').waitFor()
  await d.getByLabel('시가총액 필터 해제').click()
  await d.getByText('테스트기업', { exact: true }).waitFor()
})

test('투자 지표는 기준일 이후 보고서를 제외하고 선택한 지표의 식·금액·원문을 보여준다', async (t) => {
  const page = await browser.newPage({ viewport: { width: 1360, height: 850 } })
  t.after(() => page.close())
  page.setDefaultTimeout(5500)
  await page.route('**/api/v1/stocks/005930/financials', async (route) => {
    const json = await (await route.fetch()).json()
    Object.assign(json.data[0], {
      eps: -30,
      dividend: null,
      roe: 10,
      equityBasis: {
        parent: true,
        current: 600000000000000,
        previous: 400000000000000,
        earnings: 50000000000000,
        shares: 300,
      },
    })
    json.data.push({
      ...json.data[0],
      year: 2025,
      time: latest + dayMs,
      eps: 150,
      receipt: '20260102000001',
    })
    await route.fulfill({ json })
  })
  await page.goto(root)
  const panel = page.getByRole('region', { name: '투자 지표 풀이' })
  const metric = (name) => panel.getByRole('button', { name })
  await metric(/PER/).click()
  const detail = panel.locator('.valuation-detail')
  await detail.getByText('주가수익비율').waitFor()
  await detail.getByText(/EPS가 0원 이하/).waitFor()
  await detail.getByText('-30원').waitFor()
  assert.match(await panel.getByRole('link').getAttribute('href'), /rcpNo=20250303000001$/)
  const fullyVisible = async () =>
    assert.ok(
      await detail.evaluate((el) => {
        const area = el.closest('.company-scroll')
        const box = el.getBoundingClientRect()
        return (
          box.bottom <= area.getBoundingClientRect().bottom + 1 &&
          box.top >= area.querySelector('.company-nav').getBoundingClientRect().bottom - 1
        )
      }),
    )
  await fullyVisible()
  await page.setViewportSize({ width: 1360, height: 695 })
  await metric(/PBR/).click()
  await detail.getByText('주가순자산비율').waitFor()
  await fullyVisible()
  await page.setViewportSize({ width: 1360, height: 850 })
  await metric(/배당수익률/).click()
  await detail.getByText(/배당금 자료가 없어요/).waitFor()
  await metric(/ROE/).press('Enter')
  await detail.getByText('500,000,000,000,000원').waitFor()
  assert.equal(await metric(/ROE/).getAttribute('aria-expanded'), 'true')
  assert.equal(await metric(/PER/).getAttribute('aria-expanded'), 'false')
  await metric(/ROE/).click()
  await detail.waitFor({ state: 'detached' })
  for (const width of [1360, 390, 320]) {
    await page.setViewportSize({ width, height: 840 })
    await metric(/ROE/).click()
    await detail.getByText('500,000,000,000,000원').waitFor()
    assert.ok(await panel.evaluate((el) => el.scrollWidth <= el.clientWidth))
    await metric(/ROE/).click()
    await detail.waitFor({ state: 'detached' })
  }
})

test('시장 흐름은 60일 첫날부터 비교값을 보여 주고 날짜를 고정하면 마우스가 지나도 움직이지 않는다', async (t) => {
  const p = await browser.newPage({ viewport: { width: 1160, height: 830 } })
  t.after(() => p.close())
  p.setDefaultTimeout(5000)
  // 이관용 원본에는 공표 등락률이 없어 최신 목록에만 별도 제공한다.
  await p.route('**/api/v1/market', async (route) => {
    const json = await (await route.fetch()).json()
    for (const s of json.listings) s.rate = s.volume ? 1 : 0
    await route.fulfill({ json })
  })
  await p.goto(root)
  await p.getByLabel('시장 한눈에', { exact: true }).click()
  const board = p.getByRole('dialog', { name: '시장 한눈에' })
  await board.getByText(/전일 대비 .*%p/).waitFor()
  await board.getByText(/20일 평균의 .*배/).waitFor()
  const button = (name) => board.getByRole('button', { name, exact: true })
  await button('최근 흐름').click()
  await button('60일').click()
  const slider = board.getByRole('slider', { name: '시장 추이 날짜' })
  await slider.press('Home')
  assert.match(await slider.getAttribute('aria-valuetext'), /20거래일 평균 대비 [0-9.]+배/)
  await slider.hover({ position: { x: 350, y: 37 } })
  assert.equal(await slider.inputValue(), '0')
  await slider.click({ position: { x: 380, y: 51 } })
  const fixed = await slider.inputValue()
  assert.ok(+fixed > 0 && +fixed < 59)
  await slider.hover({ position: { x: 136, y: 83 } })
  assert.equal(await slider.inputValue(), fixed)
  await board.getByText('날짜 고정됨').waitFor()
  await button('기준일로').click()
  assert.equal(await slider.inputValue(), '59')
  await slider.hover({ position: { x: 91, y: 42 } })
  assert.ok(+(await slider.inputValue()) < 15)
  for (const width of [375, 320]) {
    await p.setViewportSize({ width, height: 800 })
    assert.ok(await board.evaluate((el) => el.scrollWidth <= el.clientWidth))
    const labels = await board
      .locator('.history-axis small')
      .evaluateAll((els) => els.map((el) => el.offsetTop))
    assert.equal(labels[0], labels[1])
  }
})

test('기본 검색창에서 저장한 관심 종목에 시장·순위·초성을 적용하고 키보드로 연다', async (t) => {
  const page = await browser.newPage({ viewport: { width: 1380, height: 860 } })
  t.after(() => page.close())
  page.setDefaultTimeout(5000)
  await page.goto(root)
  const search = page.getByRole('combobox', { name: '차트 종목 검색', exact: true })
  const popup = page.locator('.search-results')
  const filter = popup.getByRole('button', { name: '관심 종목에서 검색' })
  await search.click()
  assert.equal(await filter.count(), 0)
  await search.press('Escape')
  await page.locator('.company-tools .watch-star').click()
  await search.click()
  await search.press('Tab')
  assert.ok(await filter.evaluate((el) => document.activeElement === el))
  await filter.press('Enter')
  assert.ok(await search.evaluate((el) => document.activeElement === el))
  assert.equal(await filter.getAttribute('aria-pressed'), 'true')
  await popup.getByRole('status').getByText('1종목').waitFor()
  await popup.getByLabel('종목 순위 기준').selectOption('거래량')
  await popup.getByLabel('순위 시장').selectOption('KOSDAQ')
  await popup.getByText('조건에 맞는 관심 종목이 없어요.').waitFor()
  await popup.getByLabel('순위 시장').selectOption('전체')
  await search.fill('ㅌㅅㅌ')
  await popup.getByText('조건에 맞는 관심 종목이 없어요.').waitFor()
  await search.fill('ㅅㅅ')
  await popup.getByRole('option', { name: /삼성전자/ }).waitFor()
  await search.press('Escape')
  await popup.waitFor({ state: 'hidden' })
  await search.click()
  assert.equal(await filter.getAttribute('aria-pressed'), 'false')
  assert.equal(await popup.getByRole('listbox').getByRole('option').count(), 3)
  await search.fill('ㅌㅅㅌ')
  await search.press('Enter')
  assert.equal(await search.inputValue(), '테스트기업')
})

test('관심 종목 요약은 검색·기간을 따라가고 기준 시장은 검색으로 바뀌지 않는다', async (t) => {
  const p = await browser.newPage({ viewport: { width: 1360, height: 820 } })
  t.after(() => p.close())
  p.setDefaultTimeout(5000)
  await p.route('**/api/v1/market', async (route) => {
    const json = await (await route.fetch()).json()
    for (const s of json.listings) s.rate = s.code === '005930' ? 5 : -3
    await route.fulfill({ json })
  })
  await p.goto(root)
  await p.getByLabel('시장 한눈에', { exact: true }).click()
  const board = p.getByRole('dialog', { name: '시장 한눈에' })
  for (const name of ['삼성전자', '테스트기업'])
    await board.getByLabel(name + ' 관심 종목 추가', { exact: true }).click()
  await board.getByLabel('관심 종목만 보기').click()
  const group = board.getByRole('region', { name: '관심 종목과 시장 비교' })
  await group.getByText('상승 1').waitFor()
  await group.getByText('하락 1').waitFor()
  await group.getByText('0.00%p').waitFor()
  await board.getByLabel('시장 목록 검색').fill('ㅅㅅ')
  await group.getByText('관심 1종목 중앙값').waitFor()
  await group.getByText('전체 2종목 중앙값').waitFor()
  await group.getByText('+4.00%p').waitFor()
  await board.getByRole('button', { name: '기간 비교', exact: true }).click()
  await group.getByText(/20일 등락률/).waitFor()
  await group.getByText('0.00%p').waitFor()
  await board.getByLabel('비교 정렬').selectOption('5일 등락률')
  await group.getByText(/5일 등락률/).waitFor()
  await p.setViewportSize({ width: 320, height: 820 })
  assert.ok(await group.evaluate((el) => el.scrollWidth <= el.clientWidth))
  await board.getByLabel('관심 종목만 보기').click()
  await group.waitFor({ state: 'detached' })
})

async function openCompareSheet(page) {
  await page.goto(root)
  await page.getByRole('button', { name: '시장 한눈에', exact: true }).click()
  const board = page.getByRole('dialog', { name: '시장 한눈에' })
  await board.getByRole('button', { name: '종목 비교', exact: true }).click()
  const show = board.getByRole('button', { name: '비교표 보기' })
  await board.getByLabel('삼성전자 비교 선택').check()
  assert.ok(await show.isDisabled())
  await board.getByLabel('시장 목록 검색').fill('테스트')
  await board.getByLabel('테스트기업 비교 선택').check()
  await show.click()
  const sheet = page.getByRole('dialog', { name: '종목 비교표' })
  await sheet.getByRole('table', { name: '선택 종목 시세 비교' }).waitFor()
  return { sheet, board, show }
}

test('종목 비교표는 다른 검색에서 담은 종목을 같은 눈금으로 비교하고 닫아도 목록을 유지한다', async (t) => {
  const page = await browser.newPage({ viewport: { width: 1390, height: 840 } })
  t.after(() => page.close())
  page.setDefaultTimeout(5500)
  await page.route('**/api/v1/market', async (route) => {
    const json = await (await route.fetch()).json()
    for (const row of json.listings) row.rate = row.code === '005930' ? 1 : -2.5
    await route.fulfill({ json })
  })
  const { sheet, board, show } = await openCompareSheet(page)
  const table = sheet.getByRole('table', { name: '선택 종목 시세 비교' })
  await table.getByText('-2.50%').waitFor()
  await table.getByText('1.05배').first().waitFor()
  await sheet.getByRole('button', { name: '첫 종목과 차이' }).click()
  await table.getByText('-3.50%p').waitFor()
  await table.getByRole('button', { name: '당일 차이 자세히 비교' }).click()
  const detail = page.getByRole('dialog', { name: '항목별 비교' })
  await detail.getByText(/삼성전자의 등락률을 뺀 차이/).waitFor()
  await detail.getByText('-3.50%p').waitFor()
  await detail.getByLabel('비교할 항목').selectOption({ label: '시가총액' })
  await detail.getByRole('button', { name: '큰 값부터' }).click()
  await detail.getByRole('listitem').first().getByText('삼성전자').waitFor()
  await page.setViewportSize({ width: 320, height: 780 })
  assert.ok(await detail.evaluate((el) => el.scrollWidth <= el.clientWidth))
  await page.keyboard.press('Escape')
  await detail.waitFor({ state: 'hidden' })
  await table.getByText('-3.50%p').waitFor()
  for (const width of [1390, 375, 320]) {
    await page.setViewportSize({ width, height: 830 })
    const widths = await table
      .getByRole('columnheader')
      .evaluateAll((heads) => heads.map((el) => el.getBoundingClientRect().width))
    assert.ok(Math.abs(widths[1] - widths[2]) < 1)
    assert.ok(await sheet.evaluate((el) => el.scrollWidth <= el.clientWidth))
    assert.ok(
      await sheet.locator('.measure-scroll').evaluate((el) => el.scrollWidth <= el.clientWidth),
    )
  }
  await page.keyboard.press('Escape')
  await sheet.waitFor({ state: 'hidden' })
  assert.equal(await board.getByLabel('시장 목록 검색').inputValue(), '테스트')
  await show.click()
  await sheet.getByRole('button', { name: /비교 차트 열기/ }).click()
  await page
    .locator('.chart-legend')
    .getByText(/테스트기업/)
    .first()
    .waitFor()
  assert.equal(await page.locator('dialog[open]').count(), 0)
})

test('비교표는 연간 실적을 선택할 때만 보고서를 조회하며 공시 기준과 기준일·오류를 구분한다', async (t) => {
  const page = await browser.newPage({ viewport: { width: 1340, height: 850 } })
  t.after(() => page.close())
  page.setDefaultTimeout(5500)
  const requests = []
  let fail = true
  await page.route(/\/stocks\/[^/]+\/financials\?year=\d+$/, async (route) => {
    const url = new URL(route.request().url())
    const year = +url.searchParams.get('year')
    const second = url.pathname.includes('01999K')
    requests.push([year, second])
    if (year === 2024 && second && fail) {
      fail = false
      return route.fulfill({ status: 503, json: { message: '테스트 공시 조회 실패' } })
    }
    const json = await (await route.fetch({ url: url.origin + url.pathname + '?year=2024' })).json()
    const row = json.data[0]
    if (year === 2024) return route.fulfill({ json })
    if (year === 2023) {
      row.consolidated = !second
      row.year = year
      row.profit = second ? -20 : 50
      if (second) json.warning = '이전 연도 캐시'
    } else {
      row.time = latest + dayMs
      row.year = year
      row.profit = 9999
    }
    await route.fulfill({ json })
  })
  const { sheet } = await openCompareSheet(page)
  assert.deepEqual(requests, [])
  await sheet.getByRole('button', { name: '연간 실적', exact: true }).click()
  await sheet
    .getByRole('alert')
    .getByText(/테스트 공시 조회 실패/)
    .waitFor()
  await sheet.getByRole('button', { name: '테스트기업 실적 다시 시도' }).click()
  await sheet.getByText(/공시 2\/2종목/).waitFor()
  const report = sheet.getByRole('table', { name: '2024년 연간 실적 비교' })
  assert.equal(await report.getByRole('link').count(), 2)
  assert.match(await report.getByRole('link').first().getAttribute('href'), /rcpNo=20250303000001$/)
  assert.ok((await report.locator('.measure-bar').count()) > 0)
  await sheet.getByRole('button', { name: '매출 100원당' }).click()
  assert.equal(await report.getByText('100.00원').count(), 2)
  assert.equal(await report.getByText('18.96원').count(), 2)
  assert.equal(await report.getByText('영업이익률').count(), 0)
  const detail = page.getByRole('dialog', { name: '항목별 비교' })
  const bars = report.getByRole('row').filter({ hasText: '영업이익' }).locator('.measure-bar i')
  const size = await bars.first().evaluate((i) => i.style.width)
  await report.getByRole('button', { name: '영업이익 자세히 비교' }).click()
  await detail.getByText(/매출 100원당 비교표/).waitFor()
  assert.equal(
    await detail
      .locator('.measure-bar i')
      .first()
      .evaluate((i) => i.style.width),
    size,
  )
  await page.keyboard.press('Escape')
  await sheet.getByRole('button', { name: '공시 수치' }).click()
  const year = sheet.getByLabel('비교 사업연도')
  await year.selectOption('2023')
  await sheet.getByText(/연결과 별도 재무제표/).waitFor()
  await sheet.getByText(/이전 연도 캐시/).waitFor()
  assert.equal(await sheet.locator('.measure-bar').count(), 0)
  await sheet.getByText('-20억원').waitFor()
  await sheet.getByRole('button', { name: '영업이익 자세히 비교' }).click()
  await detail.getByText(/연결과 별도 재무제표/).waitFor()
  assert.equal(await detail.locator('.measure-bar').count(), 0)
  assert.equal(await detail.getByRole('button', { name: '큰 값부터' }).count(), 0)
  await page.keyboard.press('Escape')
  await year.selectOption('2022')
  await sheet.getByText('기준일 자료 없음').first().waitFor()
  assert.equal(await sheet.getByRole('link').count(), 0)
  assert.equal(await sheet.getByText(/9,999억/).count(), 0)
  await year.selectOption('2024')
  await sheet.getByText(/공시 2\/2종목/).waitFor()
  assert.equal(requests.length, 7)
  await page.setViewportSize({ width: 320, height: 830 })
  assert.ok(await sheet.evaluate((el) => el.scrollWidth <= el.clientWidth))
})

test('저장 시세 검사는 요청 시에만 실행하고 재시도와 일자별 제외 사유를 표시한다', async (t) => {
  const page = await browser.newPage({ viewport: { width: 1300, height: 840 } })
  t.after(() => page.close())
  page.setDefaultTimeout(6000)
  let requests = 0
  await page.route('**/api/v1/market/quality', async (route) => {
    requests++
    if (requests === 1) return route.fulfill({ status: 503, json: { message: '검사 연결 오류' } })
    const json = await (await route.fetch()).json()
    assert.deepEqual([json.days, json.quotes, json.bars, json.idle], [240, 720, 480, 240])
    assert.equal(json.issues.length, 0)
    if (requests === 3) {
      json.quotes++
      json.noRange = 1
      json.exclusions = [{ time: latest, codes: ['145210'] }]
      json.rates = { traded: 2, missing: 0, different: 0 }
    }
    await route.fulfill({ json })
  })
  await page.goto(root)
  await page.getByRole('button', { name: '데이터 관리', exact: true }).click()
  const panel = page.getByRole('region', { name: '저장 시세 검사' })
  const button = (name) => panel.getByRole('button', { name })
  await panel.waitFor()
  assert.equal(requests, 0)
  await button('저장 시세 검사').click()
  await panel.getByRole('alert').waitFor()
  await button('검사 다시 시도').click()
  await panel.getByText('추가 확인 필요').waitFor()
  await panel.getByText('공표 등락률 미제공 2종목').waitFor()
  await button('다시 검사').click()
  await panel.getByText('저장 건수와 최신 등락률 일치').waitFor()
  await panel.getByText(/미제공 1건 보기/).click()
  await panel.getByText(/145210/).waitFor()
  await page.setViewportSize({ width: 320, height: 820 })
  assert.ok(await panel.evaluate((el) => el.scrollWidth <= el.clientWidth))
  assert.equal(requests, 3)
})

test('낙폭 곡선에서 시점별 가격을 살피고 최대 낙폭의 저점으로 돌아가 차트에 표시한다', async (t) => {
  const p = await browser.newPage({ viewport: { width: 1390, height: 840 } })
  t.after(() => p.close())
  p.setDefaultTimeout(5500)
  await p.goto(root)
  await p
    .locator('canvas[tabindex]')
    .first()
    .click({ button: 'right', position: { x: 460, y: 180 } })
  await p.getByText('보이는 구간 분석', { exact: true }).click()
  const section = p.getByRole('region', { name: '고점 대비 낙폭 추이' })
  const slider = section.getByRole('slider', { name: '낙폭 확인 시점' })
  const low = await slider.getAttribute('aria-valuetext')
  assert.match(low, /종가 850원 · 고점 대비 -26.09%/)
  assert.notEqual(
    await section
      .locator('path')
      .last()
      .evaluate((el) => getComputedStyle(el).stroke),
    'none',
  )
  await slider.press('Home')
  assert.match(await slider.getAttribute('aria-valuetext'), /시가 .*고점 대비 0.00%/)
  await slider.press('End')
  const date = new Date(latest).toISOString().slice(0, 10).replaceAll('-', '.')
  assert.ok((await slider.getAttribute('aria-valuetext')).startsWith(date))
  await section.getByRole('button', { name: '최대 낙폭으로' }).click()
  assert.equal(await slider.getAttribute('aria-valuetext'), low)
  await section.getByRole('button', { name: /최대 낙폭 저점/ }).click()
  const target = p.locator('.target-caption').getByText('최대 낙폭 저점 ' + low.split(' ')[0])
  await target.waitFor()
  await p.reload()
  await target.waitFor()
})

test('종목 지도는 등락률과 면적을 따로 바꾸고 검색한 종목으로 비교표까지 연다', async (t) => {
  const p = await browser.newPage({ viewport: { width: 360, height: 810 } })
  p.setDefaultTimeout(5000)
  t.after(() => p.close())
  await p.goto(root)
  await p.getByRole('button', { name: '시장 한눈에', exact: true }).click()
  const board = p.getByRole('dialog', { name: '시장 한눈에' })
  await board.getByRole('button', { name: '종목 지도' }).click()
  const map = board.getByRole('region', { name: '종목 지도' })
  await map.getByRole('button', { name: '10개', pressed: true }).waitFor()
  const tiles = map.locator('.map-tile')
  await tiles.nth(1).waitFor()
  assert.equal(await tiles.count(), 2)
  assert.match(
    await tiles.first().getAttribute('aria-label'),
    /삼성전자.*거래대금 1위.*50.00%.*1일 등락률/,
  )
  assert.ok(await board.evaluate((n) => n.clientWidth >= n.scrollWidth))
  await tiles.first().press('ArrowRight')
  await map.getByLabel('테스트기업 지도에서 비교 추가').click()
  await map.getByLabel('지도 이전 순위').click()
  await map.getByLabel('삼성전자 지도에서 비교 추가').click()
  const area = () =>
    tiles.evaluateAll((boxes) =>
      boxes.map((el) => el.getBoundingClientRect().width * el.getBoundingClientRect().height),
    )
  await map.getByRole('button', { name: '시가총액' }).click()
  const cap = await area()
  assert.ok(Math.abs(cap[0] / cap[1] - 10) < 0.01)
  await map.getByRole('button', { name: '20일' }).click()
  await map.getByRole('button', { name: /삼성전자.*20일 등락률 [+-]/ }).waitFor()
  assert.deepEqual(await area(), cap)
  await board.getByLabel('시장 목록 검색').fill('01999K')
  await map.getByText(/목록 1종목/).waitFor()
  assert.equal(await tiles.count(), 1)
  assert.match(await tiles.first().getAttribute('aria-label'), /테스트기업.*100.00%/)
  await board.getByRole('button', { name: '비교표 보기' }).click()
  const sheet = p.getByRole('dialog', { name: '종목 비교표' })
  await sheet.getByRole('table').waitFor()
  assert.match(await sheet.locator('thead').innerText(), /테스트기업[\s\S]*삼성전자/)
  await p.keyboard.press('Escape')
  await map.getByRole('button', { name: '일봉' }).click()
  await p.locator('.chart-legend').getByText('테스트기업', { exact: true }).waitFor()
})

test('비교표 CSV는 기간 차이와 매출 100원당 수치, 자료 유무와 공시 링크를 추가 조회 없이 저장한다', async (t) => {
  const p = await browser.newPage()
  p.setDefaultTimeout(5500)
  t.after(() => p.close())
  let calls = 0
  await p.route(/\/stocks\/[^/]+\/financials\?year=\d+$/, async (route) => {
    calls++
    if (route.request().url().includes('01999K'))
      return route.fulfill({ status: 503, json: { message: '부가 오류 정보' } })
    await route.continue()
  })
  const { sheet } = await openCompareSheet(p)
  async function get(label) {
    const [file] = await Promise.all([
      p.waitForEvent('download'),
      sheet.getByLabel(label + ' 비교표 CSV 저장').click(),
    ])
    const text = await readFile(await file.path(), 'utf8')
    return [file.suggestedFilename(), text]
  }
  await sheet.getByRole('button', { name: '첫 종목과 차이' }).click()
  const [quoteFile, quote] = await get('시세')
  assert.equal(calls, 0)
  assert.match(quoteFile, /등락률차이비교-2종목.csv$/)
  assert.match(quote, /"당일 등락률 구분","","미제공","미제공"/)
  assert.match(quote, /"당일 차이","%p",,,/)
  assert.match(quote, /"5일 차이","%p",0,0,/)
  await sheet.getByRole('button', { name: '연간 실적', exact: true }).click()
  await sheet.getByText(/공시 1\/2종목/).waitFor()
  await sheet.getByRole('button', { name: '매출 100원당' }).click()
  const [filename, annual] = await get('실적')
  assert.match(filename, /2024년-매출100원당비교-2종목.csv$/)
  assert.match(annual, /"영업이익","원\/매출 100원",18\.96[\d]*,,/)
  assert.match(annual, /rcpNo=20250303000001/)
  assert.match(annual, /조회 오류/)
  assert.doesNotMatch(annual, /부가 오류 정보/)
  assert.equal(calls, 2)
})

test('토스 연결 중 직접 선택한 공공데이터 일봉은 주봉과 새로고침 후에도 유지되고 설정에서 되돌릴 수 있다', async (t) => {
  const page = await browser.newPage({ viewport: { width: 1440, height: 860 } })
  page.setDefaultTimeout(6500)
  t.after(() => page.close())
  await connectToss(page)
  await page.addInitScript(() => {
    window.EventSource = class {
      close() {}
    }
  })
  await page.route('**/api/v1/calendar', (r) =>
    r.fulfill({ json: { today: { date: '2026-09-02', integrated: null } } }),
  )
  await page.route('**/api/v1/stocks/005930/price', (r) =>
    r.fulfill({ json: { lastPrice: '1000', timestamp: null } }),
  )
  const series = []
  await page.route('**/api/v1/series/005930?*', (r) => {
    const params = new URL(r.request().url()).searchParams
    series.push(params.get('adjusted'))
    const rows = daily.filter(
      (b) => b.time >= Number(params.get('oldest')) && b.time <= Number(params.get('latest')),
    )
    return r.fulfill({ json: rows })
  })
  const btn = (name) => page.getByRole('button', { name, exact: true })
  const legend = page.locator('.chart-legend')
  await page.goto(root)
  await legend.getByText(/토스 통합 수정주가/).waitFor()
  await btn('차트 유형').click()
  await btn('KRX 일봉 기준').click()
  await legend.getByText(/일봉.*KRX 원주가/).waitFor()
  await btn('주').click()
  await legend.getByText(/주봉.*KRX 원주가/).waitFor()
  const before = series.length
  await page.reload()
  await legend.getByText(/주봉.*KRX 원주가/).waitFor()
  assert.ok(before > 0)
  assert.equal(series.length, before)
  await btn('차트 유형').click()
  assert.equal(await btn('KRX 일봉 기준').getAttribute('aria-pressed'), 'true')
  assert.equal(await btn('원주가').getAttribute('aria-pressed'), 'false')
  await page.keyboard.press('Escape')
  await btn('차트 설정').click()
  assert.ok(await page.getByLabel('시세 기준').isDisabled())
  await btn('토스 통합').click()
  await btn('적용').click()
  await legend.getByText(/주봉.*토스 통합 원주가/).waitFor()
  assert.equal(series.at(-1), 'false')
  await btn('차트 설정').click()
  await btn('공공데이터 KRX').click()
  await btn('적용').click()
  await legend.getByText(/주봉.*KRX 원주가/).waitFor()
})

test('종목 목록은 모바일에서 거래일 흐름과 관심 종목을 표시하고 검색 조건을 복원한다', async (t) => {
  const page = await browser.newPage({ viewport: { width: 320, height: 740 } })
  t.after(() => page.close())
  const button = (name) => page.getByRole('button', { name, exact: true })
  await page.goto(root)
  await button('창 추가').click()
  await button('종목 목록').click()
  const list = page.locator('.stock-list')
  const rows = list.locator('.list-stock')
  await list.getByRole('img', { name: '20일 누적 등락률 흐름' }).first().waitFor()
  assert.equal(await rows.count(), 2)
  assert.equal(await list.getByRole('img').count(), 2)
  assert.match(await list.innerText(), /거래 2종목/)
  assert.doesNotMatch(await list.innerText(), /거래정지종목/)
  await rows.first().focus()
  await page.keyboard.press('ArrowDown')
  assert.equal(await rows.nth(1).evaluate((e) => e === document.activeElement), true)
  assert.equal(await rows.first().getAttribute('aria-pressed'), 'true')
  await page.keyboard.press('Enter')
  assert.equal(await rows.nth(1).getAttribute('aria-pressed'), 'true')
  await list.getByLabel('테스트기업 관심 종목 추가').click()
  await button('목록에 관심 종목만 표시').click()
  assert.equal(await rows.count(), 1)
  const search = list.getByLabel('종목 목록 검색')
  await search.fill('ㅌㅅㅌ')
  await list.getByLabel('목록 시장').selectOption('KOSDAQ')
  await list.getByLabel('목록 정렬').selectOption('5일 등락률')
  await button('목록 내림차순').click()
  await button('종목 목록 세부 조건').click()
  await page.getByLabel('기간 비교 조건').selectOption('거래량 2배 이상')
  await button('완료').click()
  await list.getByText('조건에 맞는 거래 종목이 없어요.').waitFor()
  await button('목록 세부 조건 해제').click()
  assert.match(await rows.first().innerText(), /테스트기업/)
  assert.equal(await list.evaluate((e) => e.scrollWidth <= e.clientWidth), true)
  await page.reload()
  await rows.first().waitFor()
  assert.equal(await search.inputValue(), 'ㅌㅅㅌ')
  assert.equal(await list.getByLabel('목록 시장').inputValue(), 'KOSDAQ')
  assert.equal(await list.getByLabel('목록 정렬').inputValue(), '5일 등락률')
  assert.equal(await button('목록에 관심 종목만 표시').getAttribute('aria-pressed'), 'true')
  await button('목록 오름차순').waitFor()
  await button('KRX 일봉').click()
  await page.getByRole('tab', { name: '테스트기업 · 일봉', exact: true }).waitFor()
})

test('시장 탐색은 목록에서 고른 종목을 KRX 일봉과 회사정보에 전달하고 직전 작업공간을 복원한다', async (t) => {
  const page = await browser.newPage({ viewport: { width: 1380, height: 850 } })
  t.after(() => page.close())
  const button = (name) => page.getByRole('button', { name, exact: true })
  await page.goto(root)
  const manage = async () => {
    await button('레이아웃').click()
    await button('작업공간 저장 · 불러오기').click()
  }
  await manage()
  await button('시장 탐색 · 종목 목록과 차트, 회사정보').click()
  const row = page.locator('.list-stock').filter({ hasText: '테스트기업' })
  const chart = page.getByRole('tab', { name: '테스트기업 · 일봉', exact: true })
  await row.click()
  await chart.waitFor()
  await page.getByRole('tab', { name: '테스트기업 · 회사정보', exact: true }).waitFor()
  assert.equal(await row.getAttribute('aria-pressed'), 'true')
  await page.reload()
  await chart.waitFor()
  assert.equal(await page.locator('.pane').count(), 3)
  assert.equal(await row.getAttribute('aria-pressed'), 'true')
  await page.setViewportSize({ width: 820, height: 780 })
  await page.locator('.desk > .pane').waitFor()
  assert.equal(
    await page.locator('.desk').evaluate((el) => el.clientWidth === el.scrollWidth),
    true,
  )
  assert.equal(await page.getByRole('tablist', { name: '열린 탭' }).getByRole('tab').count(), 3)
  await chart.click()
  await page.setViewportSize({ width: 1280, height: 780 })
  await page.locator('.pane').nth(2).waitFor()
  assert.equal(await row.getAttribute('aria-pressed'), 'true')
  await manage()
  await button('직전 작업공간 복원').click()
  await page.getByRole('tab', { name: '삼성전자 · AI 채팅', exact: true }).waitFor()
  assert.equal(await page.locator('.stock-list').count(), 0)
})

test('시장 한눈에의 최신일 필터를 목록 창에 옮겨도 다른 탭의 종목은 선택 전까지 그대로다', async (t) => {
  const page = await browser.newPage({ viewport: { width: 1350, height: 820 } })
  t.after(() => page.close())
  const button = (name) => page.getByRole('button', { name, exact: true })
  await page.goto(root)
  await button('시장 한눈에').click()
  const board = page.getByRole('dialog', { name: '시장 한눈에' })
  await board.getByLabel('이전 거래일').click()
  await board.getByText(/과거 시장 ·/).waitFor()
  assert.equal(await button('목록 창 열기').count(), 0)
  await button('최신일').click()
  await board.getByText('기간 비교', { exact: true }).click()
  await board.getByLabel('시장 목록 검색').fill('01999K')
  await button('목록 창 열기').click()
  const list = page.locator('.stock-list')
  await list.getByText('테스트기업', { exact: true }).waitFor()
  assert.equal(await list.locator('.list-stock').count(), 1)
  assert.equal(await list.getByLabel('종목 목록 검색').inputValue(), '01999K')
  assert.equal(await list.getByLabel('목록 정렬').inputValue(), '20일 등락률')
  await list.getByText(/종목 연결 · 차트 1개/).waitFor()
  await page.getByRole('tab', { name: '삼성전자 · 일봉' }).waitFor()
  await list.locator('.list-stock').click()
  await page.getByRole('tab', { name: '테스트기업 · 일봉' }).waitFor()
  await page.getByRole('tab', { name: '삼성전자 · 회사정보' }).waitFor()
})

test('시장 달력의 일평균·거래일·시장 범위를 고르고 해당일 등락 분포와 종목으로 이동한다', async (t) => {
  const p = await browser.newPage({ viewport: { width: 1280, height: 860 } })
  t.after(() => p.close())
  p.setDefaultTimeout(5000)
  let requests = 0
  await p.route('**/api/v1/market/calendar?*', async (r) => {
    requests++
    if (requests === 1) return r.fulfill({ status: 503, json: { message: '달력 요청 실패' } })
    return r.continue()
  })
  const button = (name) => p.getByRole('button', { name, exact: true })
  await p.goto(root)
  await button('시장 한눈에').click()
  const board = p.getByRole('dialog', { name: '시장 한눈에' })
  assert.equal(requests, 0)
  await button('시장 달력').click()
  const calendar = p.getByRole('dialog', { name: '시장 달력', exact: true })
  await calendar.getByRole('alert').waitFor()
  await calendar.getByRole('button', { name: '다시 시도' }).click()
  const month = calendar.getByLabel('시장 달력 월 선택')
  await month.selectOption('2025.02')
  const feb = calendar.getByRole('button', { name: /2025.02 일평균 상승 종목 비율/ })
  await feb.press('ArrowRight')
  assert.equal(await month.inputValue(), '2025.03')
  await calendar.locator('.calendar-years button:focus[aria-pressed=true]').waitFor()
  await p.keyboard.press('ArrowLeft')
  assert.equal(await month.inputValue(), '2025.02')
  await calendar.getByRole('button', { name: 'KOSDAQ', exact: true }).click()
  await calendar.getByRole('button', { name: '거래대금', exact: true }).click()
  await p.setViewportSize({ width: 320, height: 780 })
  await calendar.getByRole('button', { name: /2025.02.06 거래대금/ }).click()
  const row = daily[31]
  const amount = (row.close * row.volume).toLocaleString('ko-KR') + '원'
  await calendar.getByLabel('선택한 날의 시장').getByText(amount, { exact: true }).waitFor()
  assert.equal(await calendar.evaluate((el) => el.scrollWidth <= el.clientWidth), true)
  await button('이 날짜 시장 보기').click()
  await board.getByText(/과거 시장 · 2025.02.06/).waitFor()
  assert.equal(await board.getByLabel('시장 기준일').inputValue(), '2025-02-06')
  assert.equal(
    await board.getByRole('button', { name: 'KOSDAQ', exact: true }).getAttribute('aria-pressed'),
    'true',
  )
  await board.getByText('테스트기업', { exact: true }).waitFor()
  assert.doesNotMatch(await board.innerText(), /삼성전자|거래정지종목/)
  await button('시장 달력').click()
  assert.equal(await month.inputValue(), '2025.02')
  await p.keyboard.press('Escape')
  await calendar.waitFor({ state: 'hidden' })
  assert.equal(await board.isVisible(), true)
  assert.equal(requests, 2)
})

test('영업이익 분해는 매출과 이익률 변화분을 더하고 창 너비와 보고서 주기를 바꿔도 선택을 보존한다', async (t) => {
  const p = await browser.newPage({ viewport: { width: 1320, height: 840 } })
  t.after(() => p.close())
  p.setDefaultTimeout(5000)
  await p.route('**/api/v1/stocks/005930/financials', async (r) => {
    const json = await (await r.fetch()).json()
    const base = json.data[0]
    json.data = [
      { ...base, year: 2022, sales: 100, profit: 10, margin: 10 },
      { ...base, year: 2023, sales: 120, profit: 24, margin: 20 },
      { ...base, year: 2024, sales: 150, profit: -15, margin: -10 },
    ]
    await r.fulfill({ json })
  })
  await p.goto(root)
  await p.getByRole('tab', { name: '재무', exact: true }).click()
  const panel = p.locator('.company-panel')
  const select = panel.getByLabel('비교할 실적')
  await panel.getByText('영업이익 변화 나눠 보기').click()
  const graph = panel.getByRole('group', { name: '영업이익 증감 계산' })
  assert.equal(await graph.getByRole('button').count(), 4)
  assert.match(await graph.innerText(), /-45억/)
  await select.selectOption('2023년')
  const detail = panel.locator('.profit-note')
  await graph.getByRole('button', { name: /매출 변화 \+2억/ }).click()
  assert.match(await detail.innerText(), /이전 이익률.*12억원/)
  await graph.getByRole('button', { name: /이익률 변화 \+12억/ }).click()
  assert.match(await detail.innerText(), /120억 × \(20.00% − 10.00%\)/)
  await graph.getByRole('button', { name: /이번 이익 24억/ }).click()
  assert.match(await detail.innerText(), /≈ \+14억/)
  await p.setViewportSize({ width: 320, height: 740 })
  await p.locator('.desk > .pane').waitFor()
  await detail.getByText('두 변화분의 합계').waitFor()
  assert.equal(await select.inputValue(), '2023년')
  assert.equal(await graph.evaluate((el) => el.scrollWidth <= el.clientWidth), true)
  await panel.getByRole('button', { name: '분기', exact: true }).click()
  await panel.getByRole('button', { name: '직전 분기' }).click()
  await select.selectOption('2024년 3분기')
  await panel.getByRole('button', { name: '연간', exact: true }).click()
  assert.equal(await select.inputValue(), '2023년')
  await detail.getByText('두 변화분의 합계').waitFor()
  await panel.getByRole('button', { name: '분기', exact: true }).click()
  assert.equal(await select.inputValue(), '2024년 3분기')
  assert.equal(
    await panel.getByRole('button', { name: '직전 분기' }).getAttribute('aria-pressed'),
    'true',
  )
})

test('실적 한눈에는 공시가 빠진 분기를 비우고 표와 차트의 선택을 공유한다', async (t) => {
  const p = await browser.newPage({ viewport: { width: 1320, height: 840 } })
  t.after(() => p.close())
  p.setDefaultTimeout(5000)
  await p.route('**/api/v1/stocks/005930/quarters', async (r) => {
    const json = await (await r.fetch()).json()
    const [first, , third, fourth] = json.data
    json.data.push(
      { ...first, year: 2025, profit: 2 },
      { ...third, year: 2025, consolidated: false },
      { ...fourth, year: 2025, profit: -5 },
    )
    await r.fulfill({ json })
  })
  await p.goto(root)
  await p.getByRole('tab', { name: '재무', exact: true }).click()
  await p.getByRole('button', { name: '실적 한눈에', exact: true }).click()
  const dialog = p.getByRole('dialog', { name: /삼성전자 · 실적 한눈에/ })
  const button = (name) => dialog.getByRole('button', { name, exact: true })
  const selected = dialog.getByRole('region', { name: '선택 실적' })
  await dialog
    .getByRole('table', { name: '연도별 실적표' })
    .getByRole('button', { name: /영업이익률/ })
    .click()
  await selected.getByText('18.96%').waitFor()
  await button('분기').click()
  await button('영업이익').click()
  await button('전년 대비').click()
  const grid = dialog.getByRole('table', { name: '분기별 실적표' })
  await selected.getByText('적자 전환').waitFor()
  assert.equal(await selected.getByRole('link').count(), 2)
  const q1 = grid.getByRole('button', { name: /2025년 1분기/ })
  assert.equal(await q1.innerText(), '+100.0%')
  assert.equal(await grid.getByRole('button').count(), 7)
  await q1.click()
  await p.keyboard.press('ArrowRight')
  await selected.getByText('연결·별도 기준 다름').waitFor()
  const active = grid.locator('button[aria-pressed=true]:focus')
  await active.waitFor()
  assert.match(await active.getAttribute('aria-label'), /2025년 3분기 · 별도/)
  await p.keyboard.press('ArrowDown')
  await selected.getByText('전년 자료 없음').waitFor()
  await button('순이익').click()
  await grid.getByRole('button', { name: /2025년 1분기/ }).click()
  await selected.getByText('공시 값 부족').waitFor()
  await button('최근 4분기').click()
  await selected.getByText(/2025년 1분기까지/).waitFor()
  assert.equal(await grid.getByRole('button').count(), 2)
  const [file] = await Promise.all([
    p.waitForEvent('download'),
    button('최근 4분기 실적 CSV 저장').click(),
  ])
  const csv = await readFile(await file.path(), 'utf8')
  assert.match(file.suggestedFilename(), /005930-최근4분기실적-/)
  assert.equal(csv.split('\r\n').length, 3)
  assert.match(csv, /"2024년 2분기","2025년 1분기"/)
  await button('분기').click()
  await button('영업이익').click()
  await p.setViewportSize({ width: 320, height: 740 })
  await p.locator('.desk > .pane').waitFor()
  await selected.getByText('+100.0%').waitFor()
  assert.equal(await grid.evaluate((el) => el.scrollWidth <= el.clientWidth), true)
  assert.equal(await button('전년 대비').getAttribute('aria-pressed'), 'true')
  await p.keyboard.press('Escape')
  await dialog.waitFor({ state: 'hidden' })
  assert.equal(await p.getByLabel('비교할 실적').inputValue(), '2025년 1분기')
  await p.locator('.income-selected').getByText('영업이익 2억').waitFor()
})

test('실적표를 다시 열면 다른 회계 기준의 과거 선택과 누락 연도가 화면 안에 남는다', async (t) => {
  const p = await browser.newPage()
  t.after(() => p.close())
  p.setDefaultTimeout(5000)
  await p.route('**/api/v1/stocks/005930/financials', async (r) => {
    const json = await (await r.fetch()).json()
    json.data = Array.from({ length: 24 }, (_, i) => ({
      ...json.data[0],
      year: 2001 + i,
      consolidated: i > 5,
    })).filter(({ year }) => year !== 2002)
    await r.fulfill({ json })
  })
  await p.goto(root)
  await p.getByRole('tab', { name: '재무', exact: true }).click()
  const trigger = p.getByRole('button', { name: '실적 한눈에', exact: true })
  await trigger.click()
  const grid = p.getByRole('table', { name: '연도별 실적표' })
  const newest = grid.getByRole('button', { name: /2024년 · 연결 · 영업이익률/ })
  const oldest = grid.getByRole('button', { name: /2001년 · 별도 · 영업이익률/ })
  const tint = (btn) => btn.evaluate((el) => el.style.backgroundColor)
  assert.ok(await tint(newest))
  assert.equal(await tint(oldest), '')
  await newest.press('End')
  await p.getByText(/선택한 별도 기준만/).waitFor()
  assert.ok(await tint(oldest))
  assert.equal(await tint(newest), '')
  assert.equal(await grid.getByRole('row', { name: /2002/ }).getByRole('button').count(), 0)
  await p.keyboard.press('Escape')
  await trigger.click()
  assert.equal(await oldest.getAttribute('aria-pressed'), 'true')
  await p.waitForFunction(() => {
    const table = document.querySelector('.report-rows')
    const selected = table.querySelector('[aria-pressed=true]')
    return selected.getBoundingClientRect().bottom <= table.getBoundingClientRect().bottom + 1
  })
})

test('기간 흐름은 등락 기준가를 반영하고 고정 날짜와 기준 종목, 최대 낙폭을 연결한다', async (t) => {
  const p = await browser.newPage({ viewport: { width: 1350, height: 900 } })
  t.after(() => p.close())
  p.setDefaultTimeout(5000)
  let candles = 0,
    annual = 0
  p.on('request', (r) => {
    if (r.url().includes('/financials?year=')) annual++
  })
  await p.route('**/api/v1/stocks/01999K/candles?*', async (r) => {
    candles++
    const json = await (await r.fetch()).json()
    json.at(-10).reference *= 2
    await r.fulfill({ json })
  })
  const { sheet } = await openCompareSheet(p)
  const button = (name) => sheet.getByRole('button', { name, exact: true })
  assert.equal(candles, 0)
  await button('기간 흐름').click()
  const table = sheet.getByRole('table', { name: '거래일별 종목 비교' })
  const slider = sheet.getByRole('slider', { name: '기간 흐름 날짜' })
  await sheet.getByText(/등락 기준가 변경 반영 · 테스트기업/).waitFor()
  assert.equal(candles, 1)
  assert.equal(await sheet.locator('polyline').count(), 2)
  const changed = table.getByRole('row', { name: /테스트기업/ })
  const expected = (daily.at(-1).close / (2 * daily.at(-21).close) - 1) * 100
  assert.equal(await changed.locator('td.active').innerText(), expected.toFixed(2) + '%')
  await slider.press('Home')
  assert.equal(await slider.inputValue(), '0')
  assert.equal(await changed.locator('td.active').innerText(), '0.00%')
  await slider.press('ArrowRight')
  await slider.hover()
  assert.equal(await slider.inputValue(), '1')
  await button('기준일로').click()
  assert.equal(await slider.inputValue(), '20')
  await slider.click()
  assert.equal(await slider.inputValue(), '10')
  await button('종목 간 차이').click()
  await button('테스트기업 기준으로 비교').click()
  await sheet.locator('.period-story button').first().click()
  assert.equal(await changed.locator('td.active').innerText(), '0.00%p')
  assert.match(await slider.getAttribute('aria-valuetext'), /삼성전자 \+\d+\.\d+%p/)
  const [file] = await Promise.all([
    p.waitForEvent('download'),
    button('기간 흐름 CSV 저장').click(),
  ])
  const csv = await readFile(await file.path(), 'utf8')
  assert.match(file.suggestedFilename(), /20일-기간흐름-2종목/)
  assert.equal(csv.split('\r\n').length, 43)
  assert.match(csv, /"005930","삼성전자","KOSPI","01999K","테스트기업"/)
  await button('60일').click()
  assert.equal(await button('테스트기업 기준으로 비교').getAttribute('aria-pressed'), 'true')
  assert.equal(await slider.inputValue(), '60')
  await button('고점 대비').click()
  const worst = table.getByRole('button', { name: /테스트기업 최대 낙폭/ })
  await worst.click()
  assert.equal(await changed.locator('td.active').innerText(), await worst.innerText())
  await p.setViewportSize({ width: 320, height: 740 })
  await p.locator('.desk > .pane').waitFor()
  assert.ok(await sheet.evaluate((el) => el.scrollWidth <= el.clientWidth))
  assert.ok(await table.evaluate((el) => el.scrollWidth <= el.clientWidth))
  await button('250일').click()
  await sheet.getByText(/앞선 거래일이 239일/).waitFor()
  assert.equal(await slider.count(), 0)
  await button('5일').click()
  await slider.waitFor()
  assert.equal(candles, 1)
  assert.equal(annual, 0)
})

test('기간 흐름은 조회 오류를 다시 시도하고 미거래일을 가로질러 선을 잇지 않는다', async (t) => {
  const p = await browser.newPage()
  t.after(() => p.close())
  p.setDefaultTimeout(5000)
  let attempts = 0
  await p.route('**/api/v1/stocks/01999K/candles?*', async (r) => {
    if (attempts++ === 0) return r.fulfill({ status: 503, json: { message: '종목 조회 실패' } })
    const json = await (await r.fetch()).json()
    json.splice(-10, 1)
    await r.fulfill({ json })
  })
  const { sheet } = await openCompareSheet(p)
  const button = (name) => sheet.getByRole('button', { name, exact: true })
  await button('기간 흐름').click()
  await sheet
    .getByRole('alert')
    .getByText(/종목 조회 실패/)
    .waitFor()
  await button('테스트기업 일봉 다시 시도').click()
  await sheet.getByText(/테스트기업 · .*거래 일봉 없음 · 비교 제외/).waitFor()
  assert.equal(await sheet.locator('polyline').count(), 1)
  await button('2종목 모두 5일로 비교').click()
  await sheet.getByText(/5거래일 · 2\/2종목/).waitFor()
  assert.equal(await sheet.locator('polyline').count(), 2)
  assert.equal(attempts, 2)
})

test('시장 분석 화면은 처음 열 때 불러오고 전송 실패가 기존 작업공간을 닫지 않는다', async (t) => {
  const p = await browser.newPage()
  t.after(() => p.close())
  p.setDefaultTimeout(6000)
  const errors = []
  p.on('pageerror', (e) => errors.push(e.message))
  const requests = new Set()
  await p.route(/\/assets\/MarketContents-[\w-]+\.js$/, async (r) => {
    requests.add(r.request().url())
    await r.abort()
  })
  await p.goto(root)
  const trigger = p.getByRole('button', { name: '시장 한눈에', exact: true })
  await trigger.waitFor()
  assert.equal(requests.size, 0)
  await trigger.click()
  const d = p.getByRole('dialog', { name: '시장 한눈에' })
  await d
    .getByRole('alert')
    .getByText(/시장 화면을 불러오지 못했어요/)
    .waitFor()
  assert.equal(requests.size, 1)
  await p.keyboard.press('Escape')
  await d.waitFor({ state: 'detached' })
  await p.getByRole('tab', { name: '재무', exact: true }).click()
  await p.getByRole('button', { name: '실적 한눈에', exact: true }).waitFor()
  assert.deepEqual(errors, [])
})

test('평소와 비교는 기준일을 별도 점으로 두고 선택한 거래일의 시장 목록을 연다', async (t) => {
  const p = await browser.newPage({ viewport: { width: 1320, height: 820 } })
  t.after(() => p.close())
  p.setDefaultTimeout(5500)
  await p.goto(root)
  await p.getByRole('button', { name: '시장 한눈에', exact: true }).click()
  const board = p.getByRole('dialog', { name: '시장 한눈에' })
  await board.getByLabel('이전 거래일').click()
  await board.getByText(/과거 시장 · /).waitFor()
  await board.getByRole('button', { name: 'KOSPI', exact: true }).click()
  const open = board.getByRole('button', { name: '평소와 비교', exact: true })
  await open.getByText(/직전 20거래일 평균 대비/).waitFor()
  await open.click()
  const d = p.getByRole('dialog', { name: 'KOSPI · 평소와 비교' })
  const dots = d.getByRole('group', { name: '거래일별 관측값' })
  const current = dots.locator('button[aria-pressed=true]')
  const date = d.getByLabel('분포에서 선택한 날짜')
  const view = d.getByRole('button', { name: '선택일 종목 보기' })
  await dots.waitFor()
  assert.equal(await dots.getByRole('button').count(), 21)
  assert.equal(await date.inputValue(), '20')
  assert.ok(await view.isDisabled())
  await d.getByRole('button', { name: '직전 60일' }).click()
  assert.equal(await dots.getByRole('button').count(), 61)
  await current.press('Home')
  assert.equal(await date.inputValue(), '0')
  await current.press('ArrowRight')
  assert.equal(await date.inputValue(), '1')
  assert.equal(await dots.locator('button:focus').getAttribute('aria-pressed'), 'true')
  await d.getByRole('button', { name: '분포의 이전 거래일' }).click()
  assert.equal(await date.inputValue(), '0')
  const target = new Date(latest - 61 * dayMs).toISOString().slice(0, 10)
  assert.ok((await current.getAttribute('aria-label')).includes(target.replaceAll('-', '.')))
  await p.setViewportSize({ width: 320, height: 740 })
  await p.locator('.desk > .pane').waitFor()
  assert.ok(await d.evaluate((el) => el.scrollWidth <= el.clientWidth))
  await view.click()
  await d.waitFor({ state: 'hidden' })
  await board.locator('.board-breadth').waitFor()
  assert.equal(await board.getByLabel('시장 기준일').inputValue(), target)
  assert.equal(
    await board.getByRole('button', { name: 'KOSPI', exact: true }).getAttribute('aria-pressed'),
    'true',
  )
  assert.ok(await board.evaluate((el) => el.scrollWidth <= el.clientWidth))
})

test('제목별 공시 묶음은 제출인별 원문을 보존하고 주제·단어 검색과 CSV에 반영한다', async (t) => {
  const p = await browser.newPage({ viewport: { width: 1380, height: 880 } })
  t.after(() => p.close())
  p.setDefaultTimeout(5500)
  await p.route('**/api/v1/stocks/005930/company', async (r) => {
    const json = await (await r.fetch()).json()
    json.data.filings = Array.from({ length: 48 }, (_, i) => ({
      time: latest,
      receipt: String(20250901000001 + i),
      title:
        i === 45
          ? '영업(잠정)실적'
          : i === 46
            ? '[기재정정]현금ㆍ현물배당결정'
            : i === 47
              ? '현금ㆍ현물배당결정'
              : '소유상황보고서',
      filer: '제출인' + i,
    }))
    json.data.filingCount = 48
    await r.fulfill({ json })
  })
  await p.goto(root)
  const tab = (name) => p.getByRole('tab', { name, exact: true })
  await tab('공시').click()
  const topic = p.getByLabel('공시 주제')
  const query = p.getByLabel('공시 검색')
  await p.getByText(/묶어 4줄/).waitFor()
  assert.equal(await p.locator('.filing').count(), 4)
  await p.getByRole('button', { name: /같은 제목 45건/ }).click()
  const links = p.getByRole('group', { name: /소유상황보고서 원문 목록/ })
  assert.equal(await links.getByRole('link').count(), 40)
  await links.getByRole('button', { name: '원문 더 보기 · 5건 남음' }).click()
  assert.equal(await links.getByRole('link').count(), 45)
  await tab('개요').click()
  await tab('공시').click()
  await links.waitFor()
  assert.equal(await links.getByRole('link').count(), 45)
  const download = p.getByRole('button', { name: '공시 목록 CSV 저장' })
  const [file] = await Promise.all([p.waitForEvent('download'), download.click()])
  const text = await readFile(await file.path(), 'utf8')
  assert.equal(text.split('\r\n').length, 49)
  assert.match(text, /rcpNo=20250901000045/)
  await topic.selectOption('실적·정기보고')
  await query.fill('영업 실적 제출인45')
  await p.getByText('검색 결과 1건 · 전체 48건').waitFor()
  assert.equal(await links.count(), 0)
  await topic.selectOption('배당·자사주')
  await p.getByText('일치하는 공시가 없어요.').waitFor()
  assert.ok(await download.isDisabled())
  await query.clear()
  await p.getByText('검색 결과 2건 · 전체 48건').waitFor()
  await p.setViewportSize({ width: 320, height: 740 })
  await p.locator('.desk > .pane').waitFor()
  assert.equal(await topic.inputValue(), '배당·자사주')
  assert.ok(await p.locator('.company-scroll').evaluate((el) => el.scrollWidth <= el.clientWidth))
  await p.getByRole('button', { name: '주제 해제' }).click()
  await p.getByRole('button', { name: /같은 제목 45건/ }).waitFor()
  assert.equal(await links.count(), 0)
})

test('공시 전후 시세는 접수일을 묶고 첫날 포함 여부를 바꾸며 좁은 화면에서도 KRX 거래일을 연다', async (t) => {
  const p = await browser.newPage({ viewport: { width: 1380, height: 880 } })
  t.after(() => p.close())
  p.setDefaultTimeout(5500)
  const event = 209
  const date = (i) => new Date(daily[i].time).toISOString().slice(0, 10).replaceAll('-', '.')
  const rate = (i, j) => {
    const value = 100 * (daily[j].close / daily[i].close - 1)
    return (value > 0 ? '+' : '') + value.toFixed(2) + '%'
  }
  await p.route('**/api/v1/stocks/005930/company', async (r) => {
    const json = await (await r.fetch()).json()
    json.data.filings = [239, event, event, 172].map((n, i) => ({
      time: daily[n].time,
      title: i === 3 ? '반기보고서' : '현금배당결정',
      receipt: String(20250901000100 + i),
      filer: '제출인' + i,
    }))
    json.data.filingCount = 4
    await r.fulfill({ json })
  })
  await p.goto(root)
  await p.getByRole('tab', { name: '공시', exact: true }).click()
  await p.getByLabel('공시 주제').selectOption('배당·자사주')
  const trigger = p.getByRole('button', { name: '공시 전후 시세' })
  await trigger.click()
  const d = p.getByRole('dialog', { name: /공시 전후 시세/ })
  const grid = d.getByRole('table', { name: '접수일별 등락률' })
  const selected = d.getByLabel('선택 공시')
  await d.getByText('공시 3건 · 접수일 2일').waitFor()
  assert.equal(await grid.getByRole('row').count(), 3)
  await grid.getByRole('button', { name: /20일 뒤 이후 시세 부족/ }).click()
  await selected.getByText('이후 시세 부족').waitFor()
  await p.keyboard.press('ArrowDown')
  await selected.getByText(rate(event, event + 20), { exact: true }).waitFor()
  const graph = d.getByLabel('공시 전후 일별 등락률')
  const point = graph.getByRole('button', { pressed: true })
  assert.equal(await graph.locator('.event-graph button').count(), 26)
  assert.equal(await graph.locator('.inside').count(), 20)
  assert.equal(
    await point.getAttribute('aria-label'),
    '20일 뒤 · ' + date(event + 20) + ' · ' + rate(event + 19, event + 20),
  )
  await point.press('Home')
  await point.press('ArrowRight')
  await graph.getByText(date(event - 4), { exact: true }).waitFor()
  await selected.locator('summary').click()
  assert.equal(await selected.getByRole('link').count(), 2)
  assert.match(await selected.getByRole('link').last().getAttribute('href'), /rcpNo=20250901000102/)
  await selected.locator('summary').click()
  await d.getByRole('button', { name: '직전 종가' }).click()
  await selected.getByText(rate(event - 1, event + 20), { exact: true }).waitFor()
  assert.equal(await graph.locator('.inside').count(), 21)
  const [file] = await Promise.all([
    p.waitForEvent('download'),
    d.getByRole('button', { name: '공시 전후 시세 CSV 저장' }).click(),
  ])
  const lines = (await readFile(await file.path(), 'utf8')).split('\r\n')
  assert.equal(lines.length, 3)
  assert.match(lines[1], /이후 시세 부족/)
  assert.match(lines[2], /현금배당결정/)
  assert.match(lines[2], /직전 종가/)
  assert.equal(
    Number(lines[2].split(',')[11]).toFixed(2),
    Number.parseFloat(rate(event - 1, event + 20)).toFixed(2),
  )
  await p.setViewportSize({ width: 320, height: 740 })
  await p.locator('.desk > .pane').waitFor()
  await graph.getByText(date(event - 4), { exact: true }).waitFor()
  const active = grid.getByRole('button', { pressed: true })
  await active.focus()
  for (let i = 0; i < 4; i++) await p.keyboard.press('ArrowLeft')
  await selected.getByText(rate(event - 6, event - 1), { exact: true }).waitFor()
  assert.ok(
    await active.evaluate(
      (el) =>
        el === document.activeElement &&
        el.getBoundingClientRect().left >=
          el.closest('tr').firstElementChild.getBoundingClientRect().right - 1,
    ),
  )
  for (let i = 0; i < 4; i++) await p.keyboard.press('ArrowRight')
  assert.ok(
    await active.evaluate(
      (el) =>
        el === document.activeElement &&
        el.getBoundingClientRect().right <=
          el.closest('.event-rows').getBoundingClientRect().right + 1,
    ),
  )
  assert.ok(await d.evaluate((el) => el.scrollWidth <= el.clientWidth))
  await p.keyboard.press('Escape')
  await d.waitFor({ state: 'hidden' })
  await trigger.click()
  await selected.getByText(rate(event - 1, event + 20), { exact: true }).waitFor()
  await graph.getByRole('button', { name: /^첫날 · / }).click()
  await d.getByRole('button', { name: '첫날 KRX 차트' }).click()
  await d.waitFor({ state: 'hidden' })
  await p
    .locator('.target-caption')
    .getByText('시장 기준일 ' + date(event))
    .waitFor()
})

test('같은 시장과 종목 목록은 확인된 날짜까지 비교하고 끊긴 평일을 표시한다', async (t) => {
  const p = await browser.newPage()
  t.after(() => p.close())
  p.setDefaultTimeout(5400)
  const gap = latest - 11 * dayMs
  await p.route('**/api/v1/market/context?*', async (r) => {
    const json = await (await r.fetch()).json()
    json.missingWeekday = gap
    json.days = json.days.slice(0, 11)
    json.breadth = json.breadth.filter((row) => row.time > gap)
    for (const a of Object.values(json.activity)) {
      a.changes[20] = a.changes[60] = null
      for (const k of [
        'meanVolume',
        'meanAmount',
        'close20',
        'close60',
        'high20',
        'low20',
        'trend20Bps',
      ])
        a[k] = null
    }
    await r.fulfill({ json })
  })
  await p.goto(root)
  const date = new Date(gap).toISOString().slice(0, 10)
  const message = date.replaceAll('-', '.') + ' 조회 기록이 없어 이후 11거래일만 비교해요.'
  await p.locator('.relative-detail').getByText(message, { exact: false }).waitFor()
  await p.getByRole('button', { name: '시장 한눈에', exact: true }).click()
  const board = p.getByRole('dialog', { name: '시장 한눈에' })
  await board.getByText(message, { exact: false }).waitFor()
  await board.getByRole('button', { name: '기간 비교', exact: true }).click()
  await board.getByText(/5일 전 .*20일 자료 부족.*60일 자료 부족/).waitFor()
  const [file] = await Promise.all([
    p.waitForEvent('download'),
    board.getByLabel('시장 목록 CSV 저장').click(),
  ])
  const csv = await readFile(await file.path(), 'utf8')
  assert.ok(csv.includes('미확인 평일'))
  assert.ok(csv.endsWith('"' + date + '"'))
  await board.getByRole('button', { name: '목록 창 열기' }).click()
  await p.locator('.stock-list').getByText(message, { exact: false }).waitFor()
})

test('수치 조건은 분포와 명시한 상·하한을 결합하고 취소·조회·파일·목록 복원에 같은 값을 쓴다', async (t) => {
  const p = await browser.newPage({ viewport: { width: 1360, height: 850 } })
  t.after(() => p.close())
  p.setDefaultTimeout(5800)
  await p.goto(root)
  const button = (name) => p.getByRole('button', { name, exact: true })
  await button('시장 한눈에').click()
  const board = p.getByRole('dialog', { name: '시장 한눈에' })
  const d = p.getByRole('dialog', { name: '종목 수치 조건' })
  const choose = (name) => d.getByRole('button', { name, exact: true }).click()
  await button('수치 조건 설정').click()
  const status = d.getByRole('status')
  await status.getByText('2종목 일치').waitFor()
  const group = d.getByRole('group', { name: '수치 조건 분포' })
  const bars = group.getByRole('button')
  await bars.first().click()
  assert.equal(await d.getByLabel('거래대금 상한').inputValue(), '1')
  assert.equal(await d.getByLabel('상한 포함 여부').inputValue(), '미만')
  await p.keyboard.press('ArrowRight')
  await status.getByText('0종목 일치').waitFor()
  await p.keyboard.press('Home')
  await status.getByText('2종목 일치').waitFor()
  await choose('시가총액')
  await d.getByLabel('시가총액 하한').fill('5')
  await status.getByText('1종목 일치').waitFor()
  await d.getByLabel('시가총액 상한').fill('3')
  await d.getByRole('alert').waitFor()
  assert.ok(await button('목록에 적용').isDisabled())
  await d.getByLabel('시가총액 상한').clear()
  await choose('거래량 배수')
  await d.getByLabel('거래량 배수 하한').fill('1')
  await d.getByText('일치 예시 · 삼성전자').waitFor()
  await p.setViewportSize({ width: 320, height: 740 })
  await p.locator('.desk > .pane').waitFor()
  assert.equal(await d.getByLabel('거래량 배수 하한').inputValue(), '1')
  assert.ok(await d.evaluate((el) => el.scrollWidth === el.clientWidth))
  await bars.first().focus()
  await p.keyboard.press('ArrowDown')
  assert.ok(await bars.nth(1).evaluate((el) => el === document.activeElement))
  await d.getByLabel('거래량 배수 상한').clear()
  await d.getByLabel('거래량 배수 하한').fill('1')
  await choose('목록에 적용')
  await d.waitFor({ state: 'hidden' })
  await board.getByText('시가총액 5억원 이상').waitFor()
  assert.equal(await board.locator('tbody tr').count(), 1)
  const [file] = await Promise.all([
    p.waitForEvent('download'),
    board.getByLabel('시장 목록 CSV 저장').click(),
  ])
  const csv = await readFile(await file.path(), 'utf8')
  assert.match(csv, /조건값 거래대금\(억원\).*조건값 시가총액\(억원\).*조건값 거래량 배수\(배\)/)
  assert.match(csv, /삼성전자.*거래대금 1억원 미만 · 시가총액 5억원 이상 · 거래량 배수 1배 이상/)
  await button('수치 조건 설정').click()
  await choose('수치 조건 초기화')
  await p.keyboard.press('Escape')
  await d.waitFor({ state: 'hidden' })
  await board.getByText('거래량 배수 1배 이상').waitFor()
  await button('목록 창 열기').click()
  const list = p.locator('.stock-list')
  await list.getByText('삼성전자', { exact: true }).first().waitFor()
  await p.reload()
  await list.locator('.list-stock').first().waitFor()
  assert.equal(await list.locator('.list-stock').count(), 1)
  await button('목록 수치 조건 설정').click()
  await d.getByText('거래량 배수 1배 이상', { exact: true }).waitFor()
  await choose('시가총액 조건 삭제')
  await status.getByText('2종목 일치').waitFor()
  await choose('목록에 적용')
  assert.equal(await list.locator('.list-stock').count(), 2)
})

test('저장한 수치 조건은 기준일·시장·검색어를 덮지 않고 예시와 잘못된 설정을 구분한다', async (t) => {
  const p = await browser.newPage({ viewport: { width: 360, height: 740 } })
  t.after(() => p.close())
  p.setDefaultTimeout(5400)
  await p.goto(root)
  const button = (name) => p.getByRole('button', { name, exact: true })
  await p.evaluate(() =>
    localStorage.setItem(
      'stockdeck.krx.market.ranges',
      JSON.stringify([{ name: '잘못된 조건', data: [{ field: '알 수 없음' }] }]),
    ),
  )
  await button('시장 한눈에').click()
  const board = p.getByRole('dialog', { name: '시장 한눈에' })
  const d = p.getByRole('dialog', { name: '종목 수치 조건' })
  const presets = d.locator('.range-presets')
  const toggle = presets.locator('summary')
  await board.getByLabel('시장 목록 검색').fill('ㅌㅅㅌ')
  await button('수치 조건 설정').click()
  await toggle.click()
  const title = '하루 변동 작음'
  await d.getByLabel('수치 조건 이름').fill(title)
  assert.ok(await button('저장').isDisabled())
  assert.ok(await d.evaluate((el) => el.clientWidth === el.scrollWidth))
  assert.equal(await button('잘못된 조건').count(), 0)
  await presets.getByRole('button', { name: /시가총액 .*당일 등락률/ }).click()
  await d.getByText('0종목 일치').waitFor()
  await button('시가총액 조건 삭제').click()
  await toggle.click()
  await button('저장').click()
  await presets.getByRole('button', { name: title, exact: true }).waitFor()
  await button('취소').click()
  await board.getByLabel('시장 목록 검색').fill('삼성')
  await p.setViewportSize({ width: 1360, height: 850 })
  await board.getByRole('button', { name: 'KOSPI', exact: true }).click()
  await board.getByLabel('이전 거래일').click()
  await board.locator('.past-day').waitFor()
  const date = await board.getByLabel('시장 기준일').inputValue()
  await button('수치 조건 설정').click()
  await toggle.click()
  await button(title).click()
  assert.equal(await d.getByLabel('당일 등락률 하한').inputValue(), '-1')
  assert.equal(await d.getByLabel('당일 등락률 상한').inputValue(), '1')
  await toggle.click()
  await button(title + ' 삭제').click()
  assert.equal(await button(title).count(), 0)
  await button('목록에 적용').click()
  assert.equal(await board.getByLabel('시장 기준일').inputValue(), date)
  assert.equal(await board.getByLabel('시장 목록 검색').inputValue(), '삼성')
  assert.equal(
    await board.getByRole('button', { name: 'KOSPI', exact: true }).getAttribute('aria-pressed'),
    'true',
  )
  await board.getByText('당일 등락률 -1% 이상 1% 이하').waitFor()
})

test('조건 변화는 이전일 오류와 보류를 구분하고 해당 거래일의 판정값과 차트를 연결한다', async (t) => {
  const p = await browser.newPage({ viewport: { width: 320, height: 740 } })
  t.after(() => p.close())
  p.setDefaultTimeout(5400)
  let fail = true
  const prev = latest - dayMs
  const history = []
  await p.route('**/api/v1/market/context?*', async (r) => {
    history.push(Number(new URL(r.request().url()).searchParams.get('latest')))
    await r.continue()
  })
  await p.route('**/api/v1/market/day/*', async (r) => {
    if (fail) {
      fail = false
      return r.fulfill({ status: 503, json: { message: '이전일 연결 실패' } })
    }
    const json = await (await r.fetch()).json()
    for (const row of json) {
      if (row.code === '005930') row.name = '옛이름'
      if (row.code === '01999K' && row.time === prev) row.volume = 0
    }
    await r.fulfill({ json })
  })
  await p.goto(root)
  const button = (name) => p.getByRole('button', { name, exact: true })
  await button('시장 한눈에').click()
  assert.equal(await button('조건 변화').count(), 0)
  await button('수치 조건 설정').click()
  const editor = p.getByRole('dialog', { name: '종목 수치 조건' })
  await editor.getByRole('button', { name: '거래량', exact: true }).click()
  await editor.getByLabel('거래량 하한', { exact: true }).fill('1201')
  await button('목록에 적용').click()
  await button('조건 변화').click()
  const dlg = p.getByRole('dialog', { name: '수치 조건 변화' })
  await dlg.getByRole('alert').waitFor()
  await dlg.getByText('다시 시도').click()
  await button('새로 충족 1').waitFor()
  assert.ok(!history.includes(prev))
  await button('비교 보류 1').click()
  await dlg.getByText('이전일 미거래 · 기준일 일치').waitFor()
  assert.ok(await button('이전일 차트').isDisabled())
  assert.ok(await dlg.evaluate((el) => el.clientWidth === el.scrollWidth))
  await button('5일').click()
  await button('새로 충족 2').waitFor()
  await dlg.getByRole('button', { name: '거래량 2', exact: true }).click()
  await dlg.getByLabel('구분 안에서 종목 검색').fill('ㅇㅇㄹ')
  await dlg.getByText('새로 충족 1종목').waitFor()
  const region = dlg.getByRole('region', { name: '날짜별 판정' })
  assert.match(await region.innerText(), /옛이름/)
  assert.match(await region.innerText(), /1,180주/)
  assert.match(await region.innerText(), /1,205주/)
  assert.ok(await dlg.evaluate((el) => el.clientWidth === el.scrollWidth))
  const [file] = await Promise.all([
    p.waitForEvent('download'),
    button('전체 조건 변화 CSV 저장').click(),
  ])
  const lines = (await readFile(await file.path(), 'utf8')).split('\r\n')
  assert.equal(lines.length, 3)
  assert.ok(lines.some((line) => /옛이름.*1180.*삼성전자.*1205/.test(line)))
  assert.ok(lines.some((line) => /테스트기업.*1180.*테스트기업.*1205/.test(line)))
  await p.setViewportSize({ width: 1280, height: 800 })
  await button('이전일 차트').click()
  const day = new Date(latest - 5 * dayMs).toISOString().slice(0, 10).replaceAll('-', '.')
  await p
    .locator('.target-caption')
    .getByText('시장 기준일 ' + day)
    .waitFor()
  await p.locator('.chart-target').first().waitFor()
})

test('이익과 현금은 연결 기준이 같은 연도만 합산하고 선택 연도와 표시 단위를 보존한다', async (t) => {
  const p = await browser.newPage({ viewport: { width: 1360, height: 870 } })
  t.after(() => p.close())
  p.setDefaultTimeout(5500)
  await p.route('**/api/v1/stocks/005930/financials', async (r) => {
    const json = await (await r.fetch()).json(),
      first = json.data[0]
    json.data = [
      [2018, 100, 1, 50, null],
      [2020, 0, 1, -2, 10],
      [2021, 300, 100, 70, 55],
      [2022, 200, 20, 60, 40],
      [2023, 300, 25, 15, 40],
      [2024, 500, -5, 65, 10],
    ].map(([year, sales, net, operating, capex]) => ({
      ...first,
      year,
      receipt: year + 1 + '0301000001',
      sales,
      net,
      consolidated: year !== 2021,
      details: { operating, capex },
    }))
    await r.fulfill({ json })
  })
  await p.goto(root)
  await p.getByRole('tab', { name: '재무', exact: true }).click()
  const trigger = p.getByRole('button', { name: '실적 한눈에', exact: true })
  await trigger.click()
  const dlg = p.getByRole('dialog', { name: /삼성전자 · 실적 한눈에/ })
  const choose = (name) => dlg.getByRole('button', { name, exact: true }).click()
  await choose('이익과 현금')
  const panel = dlg.getByRole('region', { name: '연간 이익과 현금' })
  const pick = (year) => panel.getByLabel('종료 연도').selectOption({ label: year + '년' })
  const bridge = panel.locator('.cash-bridge')
  const values = () => bridge.locator('button b').allTextContents()
  await panel.getByText(/순손실.*11.00원/).waitFor()
  await choose('3년')
  assert.deepEqual(await values(), ['4.00원', '14.00원', '9.00원', '5.00원'])
  assert.equal(await panel.getByRole('link').count(), 3)
  await choose('총액')
  assert.deepEqual(await values(), ['40억원', '140억원', '90억원', '50억원'])
  const [file] = await Promise.all([p.waitForEvent('download'), choose('이익과 현금 CSV 저장')])
  assert.match(file.suggestedFilename(), /005930-이익과현금-3년-/)
  const saved = (await readFile(await file.path(), 'utf8')).split('\r\n')
  assert.equal(saved.length, 8)
  assert.match(saved.at(-1), /3,2022,2024,"연결",1000,40,140,90,50,4,14,9,5,/)
  assert.equal(saved.at(-1).match(/rcpNo=/g).length, 3)
  assert.match(saved.at(-2), /연결·별도 기준이 달라요/)
  await pick(2023)
  await panel.getByText(/연결·별도 기준이 달라요/).waitFor()
  assert.equal(await bridge.count(), 0)
  await choose('1년')
  await panel.getByText(/유형자산 취득액이.*25억원/).waitFor()
  const [op, capex, free] = await bridge
    .locator('[data-metric]')
    .evaluateAll((nodes) => nodes.slice(1).map((el) => el.getBoundingClientRect().toJSON()))
  assert.ok(Math.abs(op.right - capex.right) < 0.03)
  assert.ok(Math.abs(free.left - capex.left) < 0.03)
  assert.ok(Math.abs(free.right - op.left) < 0.03)
  await choose('매출 100원당')
  await pick(2020)
  await panel.getByText(/매출 합계가 0 이하/).waitFor()
  await choose('총액')
  await panel.getByText(/흑자.*순유출/).waitFor()
  await pick(2019)
  await panel.getByText(/2019년 연간 현금흐름 자료 없음/).waitFor()
  await pick(2018)
  await panel.getByText(/유형자산 취득 자료가 부족/).waitFor()
  await choose('영업현금흐름 추이 보기')
  await p.setViewportSize({ width: 320, height: 750 })
  await p.locator('.desk > .pane').waitFor()
  const bars = panel.getByRole('region', { name: '영업현금흐름 추이' })
  await bars.locator('[aria-pressed=true]').press('End')
  await panel.getByText('2024년 · 연결').waitFor()
  await p.keyboard.press('ArrowLeft')
  await panel.getByText('2023년 · 연결').waitFor()
  assert.ok(await dlg.evaluate((e) => e.scrollWidth <= e.clientWidth))
  await p.keyboard.press('Escape')
  assert.equal(await p.getByLabel('비교할 실적').inputValue(), '2023년')
  await trigger.click()
  await bars.waitFor()
  assert.equal(
    await panel.getByRole('button', { name: '총액' }).getAttribute('aria-pressed'),
    'true',
  )
  await choose('분기')
  await dlg.getByRole('table', { name: '분기별 실적표' }).waitFor()
})

test('종목별 기여도는 전날 시총으로 계산하고 비중을 바꾸는 경우와 단순 검색을 구분한다', async (t) => {
  const p = await browser.newPage({ viewport: { width: 1250, height: 820 } })
  t.after(() => p.close())
  p.setDefaultTimeout(5400)
  await p.route('**/api/v1/market', async (r) => {
    const json = await (await r.fetch()).json()
    for (const s of json.listings) {
      const main = s.code === '005930'
      s.capitalization = main ? 10 : 90
      s.previous = 100
      s.price = main ? 90 : 120
      s.rate = main ? -10 : 20
    }
    await r.fulfill({ json })
  })
  const previous = latest - dayMs
  let requests = 0
  await p.route('**/api/v1/market/day/' + previous, async (r) => {
    if (++requests === 1)
      return r.fulfill({ status: 503, json: { message: '전일 시총 응답 없음' } })
    const json = await (await r.fetch()).json()
    for (const s of json) s.capitalization = s.code === '005930' ? 80 : 20
    await r.fulfill({ json })
  })
  await p.goto(root)
  await p.getByRole('button', { name: '시장 한눈에', exact: true }).click()
  const board = p.getByRole('dialog', { name: '시장 한눈에' })
  await board.getByRole('button', { name: '시총별' }).click()
  await board.getByRole('alert').waitFor()
  await board.getByRole('button', { name: '다시 시도' }).click()
  const summary = board.getByRole('region', { name: '시장 평균 등락률' })
  await summary.getByText('-4.00%').waitFor()
  await summary.getByText('+5.00%').waitFor()
  await summary.getByRole('button', { name: '종목별 기여도' }).click()
  const d = p.getByRole('dialog', { name: '종목별 등락 기여도' })
  const testGroup = d.getByRole('region', { name: '상위 종목 제외 비교' })
  const selection = d.getByRole('region', { name: '선택 종목 기여도' })
  await testGroup.getByText('+20.00%').waitFor()
  await selection.getByText(/≈ -8.0000%p/).waitFor()
  assert.equal(await testGroup.getByRole('button').count(), 1)
  assert.match(await d.locator('.weight-omissions').innerText(), /미거래 1/)
  const ranks = d.getByRole('group', { name: '종목별 기여도 순위' })
  await ranks.locator('[aria-pressed=true]').press('ArrowDown')
  await selection.getByText('테스트기업').waitFor()
  await d.getByRole('button', { name: '단순 평균 +5.00%' }).click()
  await selection.getByText(/≈ \+10.0000%p/).waitFor()
  await d.getByRole('button', { name: '차이 -9.00%p' }).click()
  await testGroup.getByText('0.00%p', { exact: true }).waitFor()
  await d.getByLabel('기여도 정렬').selectOption({ label: '낮은 순' })
  await d.getByLabel('기여도 종목 검색').fill('ㅅㅅㅈㅈ')
  await selection.getByText('삼성전자').waitFor()
  await selection.getByText(/≈ -3.0000%p/).waitFor()
  assert.equal(await ranks.getByRole('button').count(), 1)
  const [file] = await Promise.all([
    p.waitForEvent('download'),
    d.getByLabel('종목별 기여도 CSV 저장').click(),
  ])
  const lines = (await readFile(await file.path(), 'utf8')).split('\r\n')
  assert.equal(lines.length, 4)
  assert.match(lines[1], /삼성전자.*80,50,-8,-5,-3,2,-4,5,-9,/)
  assert.match(lines[2], /테스트기업.*20,50,4,10,-6,2,-4,5,-9,/)
  assert.match(lines[3], /거래정지종목.*미거래/)
  assert.equal(requests, 2)
  await p.setViewportSize({ width: 320, height: 765 })
  assert.ok(await d.evaluate((el) => el.scrollWidth <= el.clientWidth))
  // 검색 입력에서 첫 Escape는 검색어만 지운다.
  await d.getByLabel('기여도 종목 검색').press('Escape')
  assert.equal(await d.getByLabel('기여도 종목 검색').inputValue(), '')
  await p.keyboard.press('Escape')
  await d.waitFor({ state: 'hidden' })
  await board.getByRole('button', { name: 'KOSDAQ', exact: true }).click()
  await summary.getByText('0.00%p', { exact: true }).waitFor()
  await summary.getByRole('button', { name: '종목별 기여도' }).click()
  await selection.getByText('테스트기업').waitFor()
  assert.equal(await testGroup.count(), 0)
  assert.equal(requests, 2)
})

test('평균 추이는 날짜 고정과 하루·누적을 구분하고 일별 시세까지 검산한 후 해당 차트를 연다', async (t) => {
  const p = await browser.newPage({ viewport: { width: 320, height: 810 } })
  t.after(() => p.close())
  p.setDefaultTimeout(5800)
  const time = (n) => latest - n * dayMs
  const date = (n) => new Date(time(n)).toISOString().slice(0, 10).replaceAll('-', '.')
  let requests = 0
  await p.route('**/api/v1/market/weights?*', async (r) => {
    if (++requests === 1) return r.fulfill({ status: 503, json: { message: '비교 집계 실패' } })
    const json = await (await r.fetch()).json()
    const row = json.points.find((v) => v.market === null && v.time === time(12))
    Object.assign(row, { weighted: -2, equal: 6 })
    await r.fulfill({ json })
  })
  await p.goto(root)
  const button = (el, name) => el.getByRole('button', { name, exact: true })
  await button(p, '시장 한눈에').click()
  const board = p.getByRole('dialog', { name: '시장 한눈에' })
  await button(board, '시총별').click()
  await button(board, '평균 추이').click()
  const dlg = p.getByRole('dialog', { name: '시총 가중과 단순 평균 추이' })
  const click = (name) => button(dlg, name).click()
  await dlg.getByRole('alert').waitFor()
  await click('다시 시도')
  await dlg.getByText(/최근 20거래일 중 1일/).waitFor()
  const slider = dlg.getByRole('slider', { name: '시장 평균 날짜' })
  const ranked = dlg.getByRole('group', { name: '일별 평균 등락률' })
  assert.equal(await ranked.getByRole('button').count(), 1)
  await click(date(12) + ' 하루 평균 보기')
  assert.match(await slider.getAttribute('aria-valuetext'), /시총 가중 -2.00%.*단순 평균 \+6.00%/)
  await click('이날의 기여도')
  const detail = p.getByRole('dialog', { name: '종목별 등락 기여도' })
  await detail.getByText(/시장 집계가 달라요/).waitFor()
  assert.equal(await detail.locator('.impact').count(), 0)
  await p.keyboard.press('Escape')
  await detail.waitFor({ state: 'hidden' })
  await click('KOSPI')
  await click('60일')
  await click('누적 등락률')
  assert.equal(await slider.getAttribute('max'), '60')
  assert.equal(await dlg.locator('polyline').count(), 2)
  assert.equal(await dlg.locator('polyline[stroke-dasharray]').count(), 1)
  await slider.press('Home')
  assert.ok((await slider.getAttribute('aria-valuetext')).includes(date(60)))
  assert.equal(await button(dlg, '이날의 기여도').count(), 0)
  await slider.press('End')
  const actual = 100 * (daily.at(-1).close / daily.at(-61).close - 1)
  assert.ok((await slider.getAttribute('aria-valuetext')).includes(actual.toFixed(2) + '%'))
  const [file] = await Promise.all([p.waitForEvent('download'), click('시장 평균 추이 CSV 저장')])
  const lines = (await readFile(await file.path(), 'utf8')).split('\r\n')
  assert.equal(lines.length, 61)
  assert.match(lines[0], /시총 가중 평균.*하루 차이.*시총 가중 누적.*출처/)
  const end = lines.at(-1).split(',')
  assert.equal(end[0], '"' + date(0).replaceAll('.', '-') + '"')
  assert.equal(end[2], '"KOSPI"')
  assert.equal(end[11], '"' + date(60).replaceAll('.', '-') + '"')
  assert.ok(Math.abs(+end[7] - 100 * (daily.at(-1).close / daily.at(-2).close - 1)) < 1e-9)
  assert.ok(Math.abs(+end[12] - actual) < 1e-9)
  assert.match(end[15], /StockDeck 자체 계산/)
  await click('최근 순')
  await button(dlg, date(0) + ' 하루 평균 보기').press('ArrowDown')
  assert.ok((await slider.getAttribute('aria-valuetext')).includes(date(1)))
  await click('하루 등락률')
  assert.equal(await slider.getAttribute('max'), '59')
  assert.ok((await slider.getAttribute('aria-valuetext')).includes(date(1)))
  assert.ok(await dlg.evaluate((el) => el.clientWidth === el.scrollWidth))
  assert.ok(
    await dlg
      .locator('.period-tick span')
      .evaluateAll(
        (ticks) => ticks.length > 2 && ticks.every((t) => t.getBoundingClientRect().height < 24),
      ),
  )
  assert.equal(requests, 2)
  await p.setViewportSize({ width: 1360, height: 845 })
  await click('이날의 기여도')
  await detail.getByText('KOSPI · ' + date(1)).waitFor()
  await button(detail, '기준일 차트').click()
  await p
    .locator('.target-caption')
    .getByText('시장 기준일 ' + date(1))
    .waitFor()
  assert.equal(await p.getByRole('dialog').count(), 0)
})

test('종목 위치는 시장·시총·과거 분모를 구별하고 미거래일 공표 가격을 복구한 뒤 화면 크기가 바뀌어도 선택을 유지한다', async (t) => {
  const p = await browser.newPage({ viewport: { width: 1360, height: 910 } })
  t.after(() => p.close())
  p.setDefaultTimeout(6000)
  const last = daily.at(-1)
  const gap = daily.at(-4)
  let calls = 0
  await p.route('**/api/v1/market', async (r) => {
    const json = await (await r.fetch()).json()
    for (const s of json.listings) {
      s.market = 'KOSPI'
      s.rate = 1.2
      if (s.code !== '005930') s.amount = last.close * last.volume * 2
    }
    await r.fulfill({ json })
  })
  await p.route('**/api/v1/stocks/005930/candles?*', async (r) => {
    const rows = await (await r.fetch()).json()
    await r.fulfill({ json: rows.filter((d) => d.time !== gap.time) })
  })
  await p.route('**/api/v1/stocks/005930/non-bar-prices?*', async (r) => {
    if (++calls === 1) return r.fulfill({ status: 503, json: { message: '연결 실패' } })
    await r.fulfill({ json: [{ time: gap.time, close: gap.close, reference: gap.open }] })
  })
  await p.goto(root)
  await p.getByRole('button', { name: '종목 위치', exact: true }).click()
  const dlg = p.getByRole('dialog', { name: '삼성전자 · 종목 위치' })
  const matrix = dlg.getByRole('group', { name: '지표별 종목 위치' })
  const selected = matrix.locator('button[aria-pressed=true]')
  const reading = dlg.getByRole('region', { name: '선택 지표 해석' })
  await dlg.getByRole('alert').waitFor()
  assert.ok(await dlg.getByLabel('종목 위치 CSV 저장').isDisabled())
  assert.match(
    await selected.getAttribute('aria-label'),
    /거래대금 .*같은 시장 2종목 중 2위.*같은 시총 구간 2종목 중 2위.*과거 자료 부족/,
  )
  await dlg.getByRole('button', { name: '다시 시도' }).click()
  await reading.getByText(/기록 239일 중/).waitFor()
  await selected.press('Home')
  assert.match(await selected.getAttribute('aria-label'), /같은 시장 2종목 중 공동 1위/)
  await dlg.getByRole('button', { name: '60일', exact: true }).click()
  await matrix.getByRole('button', { name: /^60일 등락률/ }).click()
  assert.match(await selected.getAttribute('aria-label'), /과거 59일 중/)
  await p.setViewportSize({ width: 320, height: 830 })
  await p.locator('.pane[data-kind=chart]').waitFor({ state: 'detached' })
  await reading.getByText(/기록 59일 중/).waitFor()
  assert.match(await selected.getAttribute('aria-label'), /^60일 등락률/)
  assert.ok(await dlg.evaluate((d) => d.scrollWidth <= d.clientWidth))
  await selected.press('ArrowDown')
  assert.match(await selected.getAttribute('aria-label'), /^거래대금 /)
  await p.keyboard.press('Escape')
  await dlg.waitFor({ state: 'hidden' })
  await p.getByRole('button', { name: '종목 위치', exact: true }).click()
  await reading.getByText(/기록 59일 중/).waitFor()
  assert.equal(calls, 2)
  const [file] = await Promise.all([
    p.waitForEvent('download'),
    dlg.getByLabel('종목 위치 CSV 저장').click(),
  ])
  const lines = (await readFile(await file.path(), 'utf8')).split('\r\n')
  assert.equal(lines.length, 25)
  assert.match(lines[0], /큰 순위.*같음.*중앙값.*출처/)
  assert.match(lines[1], /당일 등락률.*같은 시장.*1.2,2,0,1,0,2,0,50,/)
  assert.match(lines[12], /60일 등락률.*이 종목의 과거.*거래일.*,59,1,/)
})

test('하루 요약은 비교할 두 시장과 날짜를 맞추고 상세 근거·목록·해당일 차트로 이동한다', async (t) => {
  const p = await browser.newPage({ viewport: { width: 1340, height: 910 } })
  t.after(() => p.close())
  p.setDefaultTimeout(6500)
  await p.route('**/api/v1/market', async (r) => {
    const json = await (await r.fetch()).json()
    for (const s of json.listings) s.rate = s.previous > 0 ? 100 * (s.price / s.previous - 1) : null
    await r.fulfill({ json })
  })
  let calls = 0
  await p.route('**/api/v1/market/day/' + (latest - dayMs), async (r) => {
    if (++calls === 1) return r.fulfill({ status: 503, json: { message: '전일 시총 조회 실패' } })
    await r.continue()
  })
  await p.goto(root)
  await p.locator('.topbar').getByRole('button', { name: '하루 요약' }).click()
  const board = p.getByRole('dialog', { name: '시장 한눈에' })
  const click = (name) => board.getByRole('button', { name, exact: true }).click()
  const sheet = board.locator('.daily-brief')
  const main = sheet.getByRole('region', { name: 'KOSPI 하루 요약' })
  await sheet.getByRole('alert').waitFor()
  assert.equal(await sheet.locator('.weight-summary').count(), 0)
  await click('다시 시도')
  await main.getByText('단순 평균', { exact: true }).waitFor()
  await click('이전 거래일')
  const date = new Date(latest - dayMs).toISOString().slice(0, 10)
  await sheet.getByText('KRX · ' + date.replaceAll('-', '.') + ' 종가').waitFor()
  await sheet.locator('.brief-measure svg').nth(3).waitFor()
  await sheet.getByRole('button', { name: '수치 읽는 법 보기' }).click()
  assert.match(await sheet.locator('.brief-guide dl').innerText(), /50%.*60%.*10%p/)
  await sheet.getByRole('button', { name: '수치 읽는 법 접기' }).click()
  await p.evaluate(() => {
    window.print = () => {
      document.body.dataset.printed = 'yes'
    }
  })
  await click('인쇄 · PDF')
  assert.equal(await p.locator('body').getAttribute('data-printed'), 'yes')
  await p.emulateMedia({ media: 'print' })
  assert.ok(await p.locator('#root').isHidden())
  assert.ok(await sheet.locator('.brief-guide dl').isVisible())
  assert.ok(await board.getByRole('button', { name: '인쇄 · PDF' }).isHidden())
  await p.emulateMedia({ media: 'screen' })
  assert.ok(await p.locator('#root').isVisible())
  await click('KOSPI 평소와 비교')
  await p
    .getByRole('dialog', { name: 'KOSPI · 평소와 비교' })
    .locator('.scatter-day')
    .first()
    .waitFor()
  await p.keyboard.press('Escape')
  await main.getByRole('button', { name: '종목별 기여도' }).click()
  await p
    .getByRole('dialog', { name: '종목별 등락 기여도' })
    .getByText('KOSPI · ' + date.replaceAll('-', '.'))
    .waitFor()
  await p.keyboard.press('Escape')
  await p.setViewportSize({ width: 320, height: 770 })
  assert.ok(await board.evaluate((el) => el.scrollWidth === el.clientWidth))
  await click('KOSDAQ 등락 분포 보기')
  assert.equal(await board.getByLabel('시장 기준일').inputValue(), date)
  assert.equal(
    await board.getByRole('button', { name: 'KOSDAQ', exact: true }).getAttribute('aria-pressed'),
    'true',
  )
  await click('하루 요약')
  await main.getByRole('button', { name: /삼성전자.*기준일 차트/ }).click()
  await p
    .locator('.target-caption')
    .getByText('시장 기준일 ' + date.replaceAll('-', '.'))
    .waitFor()
  assert.equal(await p.getByRole('dialog').count(), 0)
})

test('기준가 표시를 누르면 주·월봉에 묶인 날짜도 일별 그래프 안에서 이동한다', async (t) => {
  const p = await browser.newPage()
  t.after(() => p.close())
  p.setDefaultTimeout(5000)
  await p.route('**/api/v1/stocks/005930/candles?*', async (r) => {
    const json = await (await r.fetch()).json()
    json.at(-2).reference = 10000
    json.at(-1).reference = 20000
    await r.fulfill({ json })
  })
  const date = (time) => new Date(time).toISOString().slice(0, 10).replaceAll('-', '.')
  const prior = date(latest - dayMs),
    last = date(latest)
  const btn = (name) => p.getByRole('button', { name, exact: true })
  await p.goto(root)
  for (const period of ['주', '월']) {
    await btn(period).click()
    const mark = btn(prior + ' 외 1일 기준가 비교 보기')
    await mark.click()
    const slider = p.getByRole('slider', { name: '기준가 비교 날짜' })
    assert.ok((await slider.getAttribute('aria-valuetext')).startsWith(prior))
    await btn('다음 차이').click()
    assert.ok((await slider.getAttribute('aria-valuetext')).startsWith(last))
    await btn('이전 차이').click()
    assert.ok((await slider.getAttribute('aria-valuetext')).startsWith(prior))
    await p.keyboard.press('Escape')
  }
  await btn('화면 구간 분석').click()
  const slider = p.getByRole('slider', { name: '기준가 비교 날짜' })
  assert.ok((await slider.getAttribute('aria-valuetext')).startsWith(last))
  await p.locator('.basis-chart').getByRole('button', { name: '차트로 이동' }).click()
  await p
    .locator('.target-caption')
    .getByText('등락 기준가 변경 ' + last)
    .waitFor()
})

test('일별 등락표에서 관심 종목과 같은 날을 키보드로 비교하고 이전 날짜 시장과 차트를 연다', async (t) => {
  const p = await browser.newPage({ viewport: { width: 375, height: 835 } })
  t.after(() => p.close())
  p.setDefaultTimeout(7000)
  await p.goto(root)
  await p.getByRole('button', { name: '시장 한눈에', exact: true }).click()
  const board = p.getByRole('dialog', { name: '시장 한눈에' })
  const button = (name) => board.getByRole('button', { name, exact: true })
  for (const s of ['삼성전자', '테스트기업']) await button(s + ' 관심 종목 추가').click()
  await button('관심 종목만 보기').click()
  await button('일별 등락표').click()
  const dialog = p.getByRole('dialog', { name: '일별 등락표' })
  const grid = dialog.getByRole('table')
  const pressed = grid.locator('tbody button[aria-pressed=true]')
  const iso = (i) => new Date(latest - dayMs * i).toISOString().slice(0, 10)
  const date = (i) => iso(i).replaceAll('-', '.')
  const db = (name) => dialog.getByRole('button', { name, exact: true })
  await grid.waitFor()
  assert.equal(await grid.locator('tbody tr').count(), 2)
  assert.equal(await grid.locator('tbody button').count(), 10)
  await db('20일').click()
  await db('시장과 차이').click()
  for (const width of [1024, 320]) {
    await p.setViewportSize({ width, height: 735 })
    await p.waitForFunction(() => {
      const grid = document.querySelector('.move-scroll')
      const button = grid?.querySelector('button[aria-pressed=true]')
      if (!grid || !button) return false
      const bounds = button.getBoundingClientRect()
      return (
        bounds.left >= grid.querySelector('th').getBoundingClientRect().right &&
        bounds.right <= grid.getBoundingClientRect().right
      )
    })
  }
  await db('삼성전자 ' + date(0)).click()
  await pressed.press('Home')
  assert.equal(await pressed.getAttribute('aria-label'), '삼성전자 ' + date(19))
  await pressed.press('ArrowRight')
  await pressed.press('ArrowDown')
  assert.equal(await pressed.getAttribute('aria-label'), '테스트기업 ' + date(18))
  assert.ok(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth))
  assert.ok(
    await pressed.evaluate(
      (e) =>
        e.getBoundingClientRect().left >=
        e.closest('tr').querySelector('th').getBoundingClientRect().right,
    ),
  )
  await db('앞선 거래일 묶음').click()
  assert.equal(await pressed.getAttribute('aria-label'), '테스트기업 ' + date(20))
  await db('이날 시장').click()
  await board.locator('.past-day').waitFor()
  assert.equal(await board.getByLabel('시장 기준일').inputValue(), iso(20))
  assert.equal(await button('관심 종목만 보기').getAttribute('aria-pressed'), 'true')
  await button('일별 등락표').click()
  await db('삼성전자 ' + date(21)).click()
  await db('이날 차트').click()
  await p
    .locator('.target-caption')
    .getByText('시장 기준일 ' + date(21))
    .waitFor()
})

test('일별 등락표의 빈칸 사유와 표본 고정, 파일 내보내기를 확인한다', async (t) => {
  const p = await browser.newPage()
  t.after(() => p.close())
  p.setDefaultTimeout(6000)
  let attempts = 0
  await p.route('**/api/v1/market/moves?*', async (r) => {
    attempts++
    if (attempts === 1) return r.fulfill({ status: 503, json: { message: '등락표 테스트 오류' } })
    const data = await (await r.fetch()).json()
    const row = data.rows.find((v) => v.code === '01999K')
    row.bps[1] = 'idle'
    row.bps[2] = null
    row.bps[3] = 'unknown'
    await r.fulfill({ json: data })
  })
  await p.goto(root)
  await p.getByRole('button', { name: '시장 한눈에', exact: true }).click()
  await p.getByRole('button', { name: '일별 등락표', exact: true }).click()
  const dialog = p.getByRole('dialog', { name: '일별 등락표' })
  const db = (name) => dialog.getByRole('button', { name, exact: true })
  await dialog.getByText(/등락표 테스트 오류/).waitFor()
  await db('다시 시도').click()
  const date = (i) => new Date(latest - dayMs * i).toISOString().slice(0, 10).replaceAll('-', '.')
  for (const [i, reason] of ['미거래', '시세 없음', '등락률 미제공'].entries()) {
    await db('테스트기업 ' + date(i + 1)).click()
    await dialog.locator('.move-stats').getByText(reason, { exact: true }).waitFor()
    assert.ok(await db('이날 차트').isDisabled())
  }
  await db('매일 자료가 있는 1종목만').click()
  assert.equal(await dialog.locator('tbody tr').count(), 1)
  await dialog.locator('.move-readout').getByText(date(3)).waitFor()
  const [file] = await Promise.all([p.waitForEvent('download'), db('일별 등락표 CSV 저장').click()])
  const lines = (await readFile(await file.path(), 'utf8')).split('\r\n')
  assert.equal(lines.length, 11)
  assert.ok(
    lines
      .slice(1)
      .every((line) => line.includes('"005930"') && line.includes('모든 날 등락률이 있는 종목')),
  )
  await db('매일 자료가 있는 1종목만').click()
  assert.equal(await dialog.locator('tbody tr').count(), 2)
  assert.equal(attempts, 2)
})

test('분기 누적은 같은 분기까지의 실적을 합산하고 기준 연도 이동과 파일 저장을 지원한다', async (t) => {
  const p = await browser.newPage({ viewport: { width: 1320, height: 840 } })
  t.after(() => p.close())
  p.setDefaultTimeout(5000)
  await p.route('**/api/v1/stocks/005930/quarters', async (r) => {
    const json = await (await r.fetch()).json()
    json.data.push(
      ...json.data.slice(0, 3).map((v) => ({ ...v, year: 2025, profit: v.quarter * 2 })),
    )
    await r.fulfill({ json })
  })
  await p.goto(root)
  await p.getByRole('tab', { name: '재무', exact: true }).click()
  await p.getByRole('button', { name: '실적 한눈에', exact: true }).click()
  const dlg = p.getByRole('dialog', { name: /삼성전자 · 실적 한눈에/ })
  const button = (name) => dlg.getByRole('button', { name, exact: true })
  await button('분기 누적').click()
  await p.setViewportSize({ width: 375, height: 815 })
  await p.locator('.desk > .pane').waitFor()
  await button('영업이익').click()
  await dlg
    .getByRole('region', { name: '누적 실적 요약' })
    .getByText(/\+100\.0%/)
    .waitFor()
  await button('1분기부터 누적').click()
  const table = dlg.getByRole('table', { name: '1분기부터 누적 전년 동기 비교' })
  assert.match(await table.locator('tbody tr').last().innerText(), /\+6억/)
  const [file] = await Promise.all([
    p.waitForEvent('download'),
    button('분기 누적 CSV 저장').click(),
  ])
  assert.equal((await readFile(await file.path(), 'utf8')).split('\r\n').length, 25)
  await dlg.locator('.financial-column[aria-pressed=true]').press('ArrowLeft')
  await button('이 연도로 비교').click()
  assert.equal(await dlg.getByLabel('누적 실적 종료 분기').inputValue(), '2024년 3분기')
})

test('이틀 등락 비교는 양일 공통 종목을 세고 행과 열의 분모를 바꾸며 선택한 날짜 차트를 연다', async (t) => {
  const p = await browser.newPage({ viewport: { width: 320, height: 820 } })
  t.after(() => p.close())
  p.setDefaultTimeout(6000)
  let calls = 0
  await p.route('**/api/v1/market/day/' + (latest - dayMs), async (r) => {
    if (++calls === 1) return r.fulfill({ status: 503, json: { message: '전일 시세 조회 실패' } })
    await r.continue()
  })
  await p.goto(root)
  const click = (name) => p.getByRole('button', { name, exact: true }).click()
  await click('시장 한눈에')
  const dialog = p.getByRole('dialog', { name: '이틀 등락 비교' })
  const button = (name) => dialog.getByRole('button', { name, exact: true })
  const active = dialog.locator('.direction-grid [aria-pressed=true]')
  const date = (i) => new Date(latest - dayMs * i).toISOString().slice(0, 10).replaceAll('-', '.')
  await click('이틀 등락 비교')
  await dialog.getByRole('alert').waitFor()
  await button('다시 시도').click()
  await dialog.getByText('전체 공통 2종목').waitFor()
  assert.equal(await dialog.locator('.direction-grid tbody button').count(), 9)
  assert.equal(await active.locator('b').innerText(), '2')
  assert.equal(await active.locator('small').innerText(), '100.0%')
  await button(date(0).slice(5) + ' 열 기준').click()
  assert.ok((await dialog.locator('.direction-reading').innerText()).startsWith(date(0).slice(5)))
  assert.ok(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth))
  const query = dialog.getByLabel('선택한 방향에서 종목 검색')
  await query.fill('ㅅㅅㅈㅈ')
  assert.equal(await dialog.locator('.direction-list tbody tr').count(), 1)
  const [file] = await Promise.all([
    p.waitForEvent('download'),
    button('이틀 등락 비교 CSV 저장').click(),
  ])
  const lines = (await readFile(await file.path(), 'utf8')).split('\r\n')
  assert.equal(lines.length, 3)
  assert.equal(lines[1].match(/전일 대비 금액으로 계산/g).length, 2)
  await button('KOSPI').click()
  await dialog.getByText('KOSPI 공통 1종목').waitFor()
  assert.equal(calls, 2)
  await button('이전 두 거래일').click()
  await dialog.getByRole('button', { name: new RegExp('삼성전자 ' + date(2)) }).click()
  await p
    .locator('.target-caption')
    .getByText('시장 기준일 ' + date(2))
    .waitFor()
})

test('종목 요약은 시세일까지의 자료를 담고 크기를 바꿔도 단위와 인쇄 범위를 보존한다', async (t) => {
  const p = await browser.newPage({ viewport: { width: 1380, height: 910 } })
  t.after(() => p.close())
  p.setDefaultTimeout(6500)
  await p.route('**/api/v1/stocks/005930/financials', async (r) => {
    const json = await (await r.fetch()).json()
    const [first] = json.data
    json.data = [
      { ...first, year: 2023, sales: 400, profit: -20, margin: -5 },
      {
        ...first,
        sales: 500,
        profit: 50,
        net: 30,
        margin: 10,
        details: { operating: 60, capex: 80 },
      },
      { ...first, year: 2025, time: latest + dayMs },
    ]
    await r.fulfill({ json })
  })
  await p.goto(root)
  await p.getByRole('button', { name: '종목 요약', exact: true }).click()
  const dlg = p.getByRole('dialog', { name: '삼성전자 · 종목 요약' })
  const button = (name) => dlg.getByRole('button', { name, exact: true })
  await dlg.getByText('흑자 전환').waitFor()
  assert.equal(await dlg.getByRole('link').count(), 2)
  await dlg.getByText('2024년까지의 연간 실적').waitFor()
  await dlg.getByText('-4.00원').waitFor()
  const slider = dlg.getByRole('slider')
  await slider.press('Home')
  assert.match(await slider.getAttribute('aria-valuetext'), / 0\.00%$/)
  await slider.press('ArrowRight')
  assert.equal(await slider.inputValue(), '1')
  await button('종목 요약 기준일로').click()
  assert.equal(await slider.inputValue(), '20')
  await button('매출 100원당').click()
  await p.setViewportSize({ width: 320, height: 740 })
  await p.locator('.desk > .pane').waitFor()
  assert.equal(await button('매출 100원당').getAttribute('aria-pressed'), 'true')
  const row = dlg.locator('.company-accounts tbody tr').last()
  assert.deepEqual(await row.locator('td').allTextContents(), [
    '10.00',
    '6.00',
    '12.00',
    '16.00',
    '-4.00',
  ])
  assert.ok(await dlg.evaluate((e) => e.scrollWidth === e.clientWidth))
  await p.evaluate(() => {
    window.print = () => {
      document.body.dataset.printed = 'yes'
    }
  })
  await button('인쇄 · PDF').click()
  assert.equal(await p.locator('body').getAttribute('data-printed'), 'yes')
  await p.emulateMedia({ media: 'print' })
  assert.ok(await p.locator('#root').isHidden())
  assert.ok(await button('인쇄 · PDF').isHidden())
  assert.ok(await row.isVisible())
  await p.emulateMedia({ media: 'screen' })
  await p.keyboard.press('Escape')
  await dlg.waitFor({ state: 'hidden' })
})

test('목록만 보기에서 작은 화면의 당일·기간 지표와 차트 버튼은 가로로 잘리지 않고 검색과 비교 선택이 유지된다', async (t) => {
  const p = await browser.newPage({ viewport: { width: 375, height: 830 } })
  t.after(() => p.close())
  p.setDefaultTimeout(6000)
  await p.goto(root)
  await p.getByRole('button', { name: '시장 한눈에', exact: true }).click()
  const d = p.getByRole('dialog', { name: '시장 한눈에' })
  const click = (name) => d.getByRole('button', { name, exact: true }).click()
  const list = d.locator('.board-results')
  const query = d.getByLabel('시장 목록 검색')
  const fit = async (width, metrics) => {
    await p.setViewportSize({ width, height: 800 })
    await p.waitForFunction(
      () => getComputedStyle(document.querySelector('.board-results tbody tr')).display === 'grid',
    )
    assert.ok(await list.evaluate((el) => el.scrollWidth <= el.clientWidth))
    const row = list.locator('tbody tr').first()
    assert.deepEqual(
      await row.locator('td[data-label]').evaluateAll((els) => els.map((el) => el.dataset.label)),
      metrics,
    )
    assert.ok(
      await row.evaluate((el) => {
        const r = el.getBoundingClientRect()
        return [...el.querySelectorAll('td,button')].every((item) => {
          const v = item.getBoundingClientRect()
          return v.left >= r.left && v.right <= r.right && item.scrollWidth <= item.clientWidth + 1
        })
      }),
    )
  }
  await query.fill('005930')
  await click('목록만')
  assert.equal(await d.locator('.board-overview').count(), 0)
  await fit(375, ['거래대금', '거래량', '시가총액'])
  await click('종목 비교')
  await list.getByRole('checkbox', { name: '삼성전자 비교 선택' }).check()
  await click('기간 비교')
  await list.locator('td[data-label="20일 등락률"]').first().waitFor()
  await fit(320, ['5일 등락률', '20일 등락률', '60일 등락률', '거래량 배수', '거래대금 배수'])
  await d.getByText(/비교 날짜와 계산 방법/).click()
  await d.getByText(/기준가 변경과 비교 조건 읽기/).waitFor()
  await click('등락 분포')
  assert.equal(await query.inputValue(), '005930')
  assert.equal(await list.getByRole('checkbox', { name: '삼성전자 비교 선택' }).isChecked(), true)
  await click('삼성전자 차트 열기')
  await d.waitFor({ state: 'hidden' })
})

test('포털 원본 대조는 직접 요청할 때만 실행하고 0건·차이·일치 결과를 구별한다', async (t) => {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } })
  t.after(() => page.close())
  page.setDefaultTimeout(6000)
  let requests = 0
  await page.route('**/api/v1/market/verify', async (route) => {
    assert.equal(route.request().method(), 'POST')
    requests++
    if (requests === 1)
      return route.fulfill({ status: 502, json: { message: '활용 승인을 확인하세요.' } })
    const json = {
      day: latest,
      checked: latest,
      stored: 3,
      portal: 3,
      equal: 3,
      different: 0,
      onlyStored: [],
      onlyPortal: [],
      examples: [],
    }
    if (requests === 2)
      Object.assign(json, { portal: 0, equal: 0, onlyStored: ['000001', '000002', '000003'] })
    if (requests === 3)
      Object.assign(json, {
        equal: 1,
        different: 1,
        onlyStored: ['000001'],
        onlyPortal: ['000003'],
        examples: [
          {
            code: '000002',
            field: '시가총액',
            stored: '9007199254740993',
            portal: '9007199254740992',
          },
        ],
      })
    await route.fulfill({ json })
  })
  await page.goto(root)
  await page.getByRole('button', { name: '데이터 관리', exact: true }).click()
  const panel = page.getByRole('region', { name: '포털 원본 대조' })
  await panel.waitFor()
  const button = panel.getByRole('button')
  assert.equal(requests, 0)
  await button.click()
  await panel.getByRole('alert').waitFor()
  await button.click()
  await panel.getByText(/대조 보류/).waitFor()
  await button.click()
  await panel
    .getByText('000002 시가총액 · 9,007,199,254,740,993원 → 9,007,199,254,740,992원')
    .waitFor()
  for (const side of ['저장 자료', '포털'])
    await panel.getByText(side + '에만 있는 종목 1개').click()
  await page.setViewportSize({ width: 320, height: 820 })
  assert.ok(await panel.evaluate((el) => el.scrollWidth <= el.clientWidth))
  await button.click()
  await panel.getByText('3종목 모두 일치').waitFor()
  await panel.getByText('14개 항목과 비교 기준').click()
  assert.equal(await panel.getByText(/시가총액 · 9,007/).count(), 0)
  assert.equal(requests, 4)
})
