import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { chromium } from 'playwright-core'
import { preview } from 'vite'
import { openChart } from '../src/chat/chartActions.ts'
import { storageKey } from '../src/workspace/storage.ts'

const table = {
  type: 'table',
  title: '반도체 종목 비교',
  columns: ['종목', '코드', '종가(원)', '등락률'],
  rows: [
    ['삼성전자', '005930', 75300, '+1.62%'],
    ['SK하이닉스', '000660', 184200, '+2.33%'],
  ],
}
const figure = {
  type: 'plot',
  kind: 'bar',
  title: '영업이익 추이',
  unit: '억 원',
  labels: ['1분기', '2분기', '3분기', '4분기'],
  series: [
    { name: '삼성전자', values: [325, 412, null, 636] },
    { name: 'SK하이닉스', values: [-130, 190, 220, 395] },
  ],
}
const action = {
  type: 'action',
  label: '두 차트와 보고서 배치',
  steps: [
    {
      ...openChart('005930'),
      target: 'existing',
      months: 6,
      drawings: [
        { kind: 'horizontal', start: { date: null, price: 74000 }, end: null, text: '지지선' },
      ],
    },
    { ...openChart('000660'), months: 6, studies: [{ key: 'macd', periods: [] }] },
    { type: 'report' },
  ],
}
const answer = {
  markdown:
    '### 반도체 비교\n**예시 데이터**입니다. [삼성전자 차트](/chart/005930)와 [SK하이닉스 정보](/company/000660)를 열어 보세요.\n\n![추적 이미지](https://example.com/leak) [외부](javascript:alert(1)) <script>window.bad=1</script>',
  blocks: [
    table,
    figure,
    { ...figure, kind: 'line', title: '분기별 비교' },
    {
      ...figure,
      title: '관심 비중',
      kind: 'pie',
      unit: '%',
      labels: ['삼성전자', 'SK하이닉스'],
      series: [{ name: '비중', values: [60, 40] }],
    },
    { type: 'stock', code: '005930' },
    action,
    { type: 'followUp', label: '3개월 비교', question: '최근 3개월도 비교해 줘.' },
  ],
}
let server, browser
before(async () => {
  server = await preview({ preview: { host: '127.0.0.1', port: 0 } })
  browser = await chromium.launch(
    process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' },
  )
})
after(async () => {
  await browser?.close()
  await server?.close()
})

const button = (area, name) => area.getByRole('button', { name, exact: true })
const chat = (p) => p.locator('.chat-panel')
const input = (p) => p.getByLabel('AI 메시지')
async function open(t, reply) {
  const p = await browser.newPage({ viewport: { width: 1500, height: 990 } })
  const url = server.resolvedUrls.local[0]
  const errors = []
  p.setDefaultTimeout(5000)
  p.on('pageerror', (e) => errors.push(e.message))
  p.on('request', (r) => {
    if (!r.url().startsWith(url) && !r.url().startsWith('blob:')) errors.push(r.url())
  })
  t.after(async () => {
    await p.close()
    assert.deepEqual(errors, [])
  })
  await p.route('**/api/v1/chat/status', (route) => route.fulfill({ json: { provider: 'codex' } }))
  await p.route('**/api/v1/chat/models', (route) =>
    route.fulfill({
      json: [
        { id: 'test-light', name: 'Test Light', efforts: ['low'], isDefault: true },
        { id: 'test-pro', name: 'Test Pro', efforts: ['medium', 'high'] },
      ],
    }),
  )
  await p.route('**/api/v1/chat', async (route) => {
    const data = route.request().postDataJSON()
    const result =
      data.question === '위험' ? { markdown: '본문', blocks: [{ type: 'shell' }] } : answer
    const events = [
      { type: 'session', session: 'a'.repeat(64) },
      { type: 'answer', answer: result },
    ]
    if (data.question === '대기') await reply
    await route.fulfill({
      contentType: 'application/x-ndjson',
      body: events.map((e) => JSON.stringify(e) + '\n').join(''),
    })
  })
  await p.goto(url + '?demo=1')
  await chat(p).getByText('Codex').waitFor()
  return p
}
async function ask(p, text = '삼성전자와 SK하이닉스의 실적과 차트를 비교해 줘.') {
  await input(p).fill(text)
  await input(p).press('Enter')
}
async function undo(p) {
  await button(p.locator('.ai-notice'), '실행 취소').click()
  await p.locator('.ai-notice').waitFor({ state: 'hidden' })
}
test('연결 확인·미설정·오류·제공자 변경 중 Enter와 버튼 모두 미전송 초안을 보호한다', async (t) => {
  const p = await open(t)
  const calls = []
  p.on('request', (r) => {
    if (r.url().endsWith('/chat')) calls.push(r.postDataJSON())
  })
  const pending = Promise.withResolvers()
  t.after(() => pending.resolve())
  let attempt = 0
  await p.route('**/api/v1/chat/status', async (r) => {
    attempt++
    if (attempt === 1) await pending.promise
    if (attempt === 2) return r.fulfill({ status: 503, json: { message: '오프라인' } })
    return r.fulfill({
      json: { provider: attempt === 1 ? null : attempt === 3 ? 'codex' : 'openai' },
    })
  })
  await button(chat(p), 'Codex').click()
  const send = button(chat(p), '보내기')
  const picker = button(chat(p), 'AI 모델 선택')
  await button(chat(p), '연결 확인 중').waitFor()
  assert.ok(await picker.isVisible())
  assert.ok(await picker.isDisabled())
  await ask(p, '초안을 지켜 줘')
  assert.ok(await send.isDisabled())
  pending.resolve()
  await button(chat(p), 'AI 미연결').waitFor()
  assert.ok(await picker.isVisible())
  assert.equal(await picker.innerText(), '모델 선택')
  assert.ok(await picker.isDisabled())
  assert.ok(await send.isDisabled())
  await input(p).press('Enter')
  await button(chat(p), '다시 확인').click()
  await button(chat(p), '연결 확인 실패').waitFor()
  assert.ok(await picker.isVisible())
  assert.ok(await picker.isDisabled())
  assert.ok(await send.isDisabled())
  await button(chat(p), '다시 확인').click()
  await button(chat(p), 'Codex').waitFor()
  assert.ok(await picker.isEnabled())
  await send.click()
  await chat(p)
    .getByText(/제공자가 바뀌었어요/)
    .waitFor()
  assert.equal(await input(p).inputValue(), '초안을 지켜 줘')
  assert.equal(calls.length, 0)
  await input(p).press('Enter')
  await chat(p).locator('.ai-answer').waitFor()
  assert.equal(calls.length, 1)
  assert.equal(calls[0].provider, 'openai')
})

test('배경 차트를 포함한 전송 범위와 요청 본문은 일치하고 모두 제외한 선택도 복원한다', async (t) => {
  const p = await open(t)
  const { initialWorkspace } = await import('../src/workspace/state.ts')
  const { serialize } = await import('../src/workspace/storage.ts')
  const { findListing } = await import('../src/market/catalog.ts')
  const { chartSummary } = await import('../src/chat/chartData.ts')
  const state = initialWorkspace()
  const daily = state.panels['tab-chart']
  const monthly = { ...daily, interval: '월', count: 23 }
  state.panels['tab-month'] = monthly
  state.panels['tab-week'] = { ...daily, interval: '주', stock: findListing('000660') }
  state.layout = {
    kind: 'group',
    tabs: ['tab-chart', 'tab-month', 'tab-week', 'tab-chat'],
    active: 'tab-chat',
  }
  state.current = 'tab-chat'
  await p.addInitScript(
    ([key, s]) => {
      if (sessionStorage.getItem('scope-sample')) return
      sessionStorage.setItem('scope-sample', '1')
      localStorage.setItem(key, s)
    },
    [storageKey, serialize(state)],
  )
  await p.reload()
  await button(chat(p), 'Codex').waitFor()
  const scope = chat(p).locator('.chat-scope')
  assert.match(await scope.innerText(), /차트 3개.*배경 3개/)
  await scope.click()
  const details = p.locator('.scope-details')
  await button(details, '현재 종목만').click()
  assert.equal(await details.locator('input:checked').count(), 2)
  await details.getByRole('checkbox', { name: /삼성전자 · 일봉/ }).uncheck()
  assert.equal(await details.locator('input:checked').count(), 1)
  await details.getByText(/23봉/).waitFor()
  await button(details, '확인').click()
  const sent = () => p.waitForRequest((r) => r.url().endsWith('/chat'))
  const [first] = await Promise.all([sent(), ask(p, '월봉만 분석')])
  assert.deepEqual(first.postDataJSON().context.charts, [chartSummary(monthly)])
  await chat(p).locator('.ai-answer').waitFor()
  await scope.click()
  await button(details, '모두 제외').click()
  await button(details, '확인').click()
  await p.waitForFunction(
    (key) => JSON.parse(localStorage.getItem(key))?.panels['tab-chat'].chartIds?.length === 0,
    storageKey,
  )
  await p.reload()
  await button(chat(p), 'Codex').waitFor()
  assert.match(await scope.innerText(), /차트 0개/)
  await input(p).fill('차트 제외')
  const [last] = await Promise.all([sent(), button(chat(p), '보내기').click()])
  assert.deepEqual(last.postDataJSON().context.charts, [])
})

test('AI 표, 그래프, 종목 카드, 안전한 링크, 후속 질문과 다운로드', async (t) => {
  const p = await open(t)
  await ask(p)
  await chat(p).locator('.ai-answer').waitFor()
  assert.equal(await chat(p).locator('img:not(.bot-label img),a[href],script').count(), 0)
  assert.equal(await chat(p).locator('h3').innerText(), '반도체 비교')
  const table = chat(p).getByRole('table', { name: '반도체 종목 비교' })
  await button(table, '종가(원)').click()
  await button(table, '종가(원)').click()
  assert.match(await table.locator('tbody tr').first().innerText(), /SK하이닉스/)
  const [file] = await Promise.all([
    p.waitForEvent('download'),
    button(chat(p), 'CSV 저장').click(),
  ])
  const csv = await readFile(await file.path(), 'utf8')
  assert.match(csv.split('\r\n')[1], /000660/)
  const plots = chat(p).locator('.ai-plot')
  assert.equal(await plots.count(), 3)
  for (const label of figure.labels) await plots.first().locator('svg').getByText(label).waitFor()
  const [image] = await Promise.all([
    p.waitForEvent('download'),
    button(plots.first(), '그래프 PNG 저장').click(),
  ])
  assert.equal((await readFile(await image.path())).subarray(1, 4).toString(), 'PNG')
  await button(plots.first(), '표').click()
  await chat(p).getByRole('table', { name: '영업이익 추이' }).waitFor()
  await button(chat(p), '그래프').click()
  await plots.first().getByRole('slider').press('Home')
  assert.equal(await plots.first().getByRole('slider').inputValue(), '0')
  await button(chat(p), 'SK하이닉스 정보').click()
  await p
    .locator('.pane[data-kind=company]')
    .getByRole('combobox', { name: '회사정보 종목 검색' })
    .waitFor()
  assert.equal(await p.getByLabel('회사정보 종목 검색').inputValue(), 'SK하이닉스')
  await undo(p)
  await button(chat(p), '3개월 비교').click()
  assert.equal(await input(p).inputValue(), '최근 3개월도 비교해 줘.')
  await button(chat(p), '보고서로 열기').click()
  await p.locator('.ai-report .ai-answer').waitFor()
  await p.reload()
  await p.locator('.ai-report .ai-answer').waitFor()
  assert.equal(await p.locator('.ai-report .ai-plot').count(), 3)
})
test('복합 동작을 선택하거나 질문 한 건에 바로 적용하고 기존 창으로 복원한다', async (t) => {
  const p = await open(t)
  await ask(p)
  await button(chat(p), action.label).waitFor()
  assert.equal(await p.locator('.pane[data-kind=chart]').count(), 1)
  await button(chat(p), action.label).click()
  await p.locator('.ai-report .ai-answer').waitFor()
  await p.locator('.pane[data-kind=chart]').nth(1).waitFor()
  await p.waitForFunction((key) => {
    const state = JSON.parse(localStorage.getItem(key))
    return state?.panels['tab-chart'].drawings[0]?.origin === 'ai'
  }, storageKey)
  const state = await p.evaluate((key) => JSON.parse(localStorage.getItem(key)), storageKey)
  assert.equal(state.panels['tab-chart'].drawings[0].origin, 'ai')
  assert.equal(
    Object.values(state.panels)
      .find((panel) => panel.kind === 'chart' && panel.stock === '000660')
      .studies.at(-1).key,
    'macd',
  )
  assert.equal(await chat(p).locator('.exchange').count(), 1)
  await undo(p)
  assert.equal(await p.locator('.pane[data-kind=chart]').count(), 1)
  await chat(p).getByLabel('바로 적용').check()
  await ask(p, '바로 배치해 줘')
  await p.locator('.ai-report').waitFor()
  assert.equal(await chat(p).locator('.exchange').count(), 2)
  assert.ok(!(await chat(p).getByLabel('바로 적용').isChecked()))
  await p.reload()
  await p.locator('.ai-report').waitFor()
  await chat(p).locator('.ai-answer').nth(1).waitFor()
  assert.equal(await chat(p).locator('.ai-answer').count(), 2)
  await p.setViewportSize({ width: 375, height: 750 })
  await p.getByRole('tab', { name: '삼성전자 · AI 채팅', exact: true }).click()
  await chat(p).locator('.messages').waitFor()
  assert.ok(
    await chat(p)
      .locator('.messages')
      .evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
  )
})
test('다른 채팅으로 전환한 뒤에도 원래 탭에만 답하고 미허용 동작은 거부한다', async (t) => {
  const reply = Promise.withResolvers()
  t.after(() => reply.resolve())
  const p = await open(t, reply.promise)
  await Promise.all([p.waitForRequest((r) => r.url().endsWith('/chat')), ask(p, '대기')])
  await button(chat(p), '새 대화').click()
  await chat(p).getByText('Codex').waitFor()
  await ask(p, '위험')
  await chat(p).getByRole('alert').waitFor()
  assert.equal(await chat(p).locator('.ai-answer').count(), 0)
  reply.resolve()
  await p.locator('.pane[data-kind=chat] .tab-main').first().click()
  await chat(p).locator('.ai-answer').waitFor()
  assert.equal(await chat(p).getByText('대기', { exact: true }).count(), 1)
})

test('닫은 대화를 검색해서 다시 열고 서버와 브라우저 기록을 함께 삭제한다', async (t) => {
  const p = await open(t)
  let deleted
  await p.route('**/api/v1/chat/forget', (route) => {
    deleted = route.request().postDataJSON().session
    return route.fulfill({ json: { ok: true } })
  })
  await button(chat(p), 'AI 모델 선택').click()
  await button(p, 'Test Pro').click()
  await ask(p, '주봉을 비교해 줘')
  await chat(p).locator('.ai-answer').waitFor()
  await button(chat(p), '새 대화').click()
  await p.locator('.pane[data-kind=chat] .tab-close').first().click()
  await p.reload()
  await button(chat(p), '대화 기록').click()
  const search = p.getByLabel('대화 기록 검색')
  await search.fill('없는 질문')
  await p.getByText('검색 결과가 없어요.').waitFor()
  await search.fill('005930')
  await p.locator('.chat-history-item').click()
  await chat(p).locator('.ai-answer').waitFor()
  assert.equal(await chat(p).locator('.bubble').innerText(), '주봉을 비교해 줘')
  const [turn] = await Promise.all([
    p.waitForRequest((r) => r.url().endsWith('/chat')),
    ask(p, '이어서'),
  ])
  assert.equal(turn.postDataJSON().session, 'a'.repeat(64))
  assert.equal(turn.postDataJSON().model, 'test-pro')
  await chat(p).locator('.ai-answer').nth(1).waitFor()
  await button(chat(p), '대화 삭제').click()
  await button(p, '삭제하기').click()
  await chat(p).locator('.welcome').waitFor()
  assert.equal(deleted, 'a'.repeat(64))
  await button(chat(p), '대화 기록').click()
  await p.getByText('저장된 대화가 없어요.').waitFor()
})

test('서버 연결이 끊긴 상태에서는 사용자가 명시한 경우에만 브라우저 기록을 지운다', async (t) => {
  const p = await open(t)
  await p.route('**/api/v1/chat/forget', (route) => route.fulfill({ status: 503, json: {} }))
  await ask(p)
  await chat(p).locator('.ai-answer').waitFor()
  await button(chat(p), '대화 기록').click()
  await p.locator('.chat-history-item').click()
  assert.equal(await p.locator('.pane[data-kind=chat] .tab-main').count(), 1)
  await button(chat(p), '대화 삭제').click()
  await button(p, '삭제하기').click()
  await button(p, '브라우저 기록만 삭제').waitFor()
  assert.equal(await chat(p).locator('.ai-answer').count(), 1)
  await button(p, '브라우저 기록만 삭제').click()
  await chat(p).locator('.welcome').waitFor()
  await button(chat(p), '대화 기록').click()
  await p.getByText('저장된 대화가 없어요.').waitFor()
})

test('질문별로 고른 모델을 표시하고 같은 대화에서 모델을 바꾸고 복원한다', async (t) => {
  const reply = Promise.withResolvers()
  t.after(() => reply.resolve())
  const p = await open(t, reply.promise)
  const picker = button(chat(p), 'AI 모델 선택')
  const [models] = await Promise.all([
    p.waitForRequest((r) => r.url().endsWith('/chat/models')),
    picker.click(),
  ])
  assert.deepEqual(models.postDataJSON(), { provider: 'codex' })
  assert.equal(models.headers()['x-stockdeck-ai'], '1')
  await button(p, 'Test Light').click()
  const [first] = await Promise.all([
    p.waitForRequest((r) => r.url().endsWith('/chat')),
    ask(p, '대기'),
  ])
  assert.equal(first.postDataJSON().model, 'test-light')
  assert.ok(await picker.isDisabled())
  reply.resolve()
  await chat(p).locator('.ai-answer').waitFor()
  await picker.click()
  assert.equal(await button(p, 'Test Light').getAttribute('aria-pressed'), 'true')
  await button(p, 'Test Pro').click()
  const effort = button(chat(p), '추론 강도 선택')
  await effort.click()
  assert.equal(await button(p, '낮음 low').count(), 0)
  await button(p, '높음 high').click()
  await p.reload()
  await effort.getByText('추론 높음').waitFor()
  await picker.getByText('test-pro').waitFor()
  const [second] = await Promise.all([
    p.waitForRequest((r) => r.url().endsWith('/chat')),
    ask(p, '이어서'),
  ])
  assert.equal(second.postDataJSON().session, 'a'.repeat(64))
  assert.equal(second.postDataJSON().model, 'test-pro')
  assert.equal(second.postDataJSON().effort, 'high')
  await chat(p).locator('.bot-label').getByText('추론 높음').waitFor()
  await chat(p).locator('.ai-answer').nth(1).waitFor()
  assert.deepEqual(await chat(p).locator('.bot-label small[title]').allTextContents(), [
    'test-light',
    'test-pro',
  ])
  await button(chat(p), '새 대화').click()
  await picker.getByText('test-pro').waitFor()
  assert.equal(await chat(p).locator('.exchange').count(), 0)
  await effort.getByText('추론 높음').waitFor()
  await p.setViewportSize({ width: 375, height: 750 })
  await p.getByRole('tab', { name: '삼성전자 · AI 채팅 2', exact: true }).click()
  assert.ok(
    await chat(p)
      .locator('.chat-tools')
      .evaluate((e) => e.scrollWidth <= e.clientWidth + 1),
  )
  assert.ok(
    await chat(p)
      .locator('.composer-actions')
      .evaluate(
        (e) =>
          e.scrollWidth <= e.clientWidth + 1 &&
          !!e.querySelector('.model-picker') &&
          !!e.querySelector('.effort-picker'),
      ),
  )
})

test('목록 오류 후 모델을 다시 조회하고 제공자를 바꾸면 이전 모델을 보내지 않는다', async (t) => {
  const p = await open(t)
  await p.route(
    '**/api/v1/chat/models',
    (route) => route.fulfill({ status: 502, json: { message: '모델 목록 오류' } }),
    { times: 1 },
  )
  await button(chat(p), 'AI 모델 선택').click()
  await p.getByText('모델 목록 오류').waitFor()
  await button(p, '모델 목록 새로고침').click()
  await button(p, 'Test Pro').click()
  await button(chat(p), '추론 강도 선택').click()
  await button(p, '높음 high').click()
  await p.route('**/api/v1/chat/status', (route) => route.fulfill({ json: { provider: 'openai' } }))
  await button(chat(p), 'Codex').click()
  await button(chat(p), 'OpenAI API · 유료').waitFor()
  const [request] = await Promise.all([p.waitForRequest((r) => r.url().endsWith('/chat')), ask(p)])
  assert.equal(request.postDataJSON().provider, 'openai')
  assert.equal(request.postDataJSON().model, undefined)
  assert.equal(request.postDataJSON().effort, undefined)
  await chat(p).locator('.ai-answer').waitFor()
})

test('기본 모델의 추론 강도를 선택하고 호환되지 않는 모델로 바꾸면 초기화한다', async (t) => {
  const p = await open(t)
  const picker = button(chat(p), 'AI 모델 선택')
  const effort = button(chat(p), '추론 강도 선택')
  await effort.click()
  await button(p, '낮음 low').click()
  await picker.getByText('test-light').waitFor()
  await effort.getByText('추론 낮음').waitFor()
  await picker.click()
  await button(p, 'Test Pro').click()
  await effort.getByText('추론 기본').waitFor()
  await effort.click()
  await button(p, '보통 medium').click()
  await effort.click()
  await button(p, '기본').click()
  const [req] = await Promise.all([p.waitForRequest((r) => r.url().endsWith('/chat')), ask(p)])
  assert.equal(req.postDataJSON().effort, undefined)
  await chat(p).locator('.ai-answer').waitFor()
})

test('본문과 표의 수치를 조회 자료와 대조하고 불일치 시 자동 적용을 멈추며 보고서에서도 근거를 연다', async (t) => {
  const p = await open(t)
  const data = []
  await p.route('**/api/v1/chat/query', (r) => {
    data.push(r.request().postDataJSON().data)
    return r.fulfill({ json: { ok: true } })
  })
  let prefetch = []
  await p.route('**/api/v1/chat', (r) => {
    prefetch = r.request().postDataJSON().prefetch
    const events = [
      ...prefetch.map((query, i) => ({
        type: 'query',
        query,
        ref: i + 1,
        id: String(i).repeat(64),
        auto: true,
      })),
      { type: 'session', session: 'd'.repeat(64) },
      {
        type: 'answer',
        answer: {
          markdown:
            '예시 데이터. 일봉 RSI(14)는 70.63입니다. [근거 1](/source/1)\n\n5거래일 외국인 2,183억 원 순매수. 11-30 하루만 보면 외국인 373억 원 순매도. [근거 2](/source/2)\n\n[거짓 근거](/source/16)',
          blocks: [
            {
              type: 'table',
              title: '지표 [근거 1](/source/1)',
              columns: ['종목', '종가(원)', 'RSI(14)', '근거'],
              rows: [['삼성전자', 75300, 71.63, '[근거 1](/source/1)']],
            },
            { type: 'action', label: '새 차트', steps: [openChart('005930')] },
          ],
        },
      },
    ]
    return r.fulfill({
      contentType: 'application/x-ndjson',
      body: events.map((e) => JSON.stringify(e) + '\n').join(''),
    })
  })
  await chat(p).getByLabel('바로 적용').check()
  await ask(p, '삼성전자 최근 60거래일 일봉 RSI와 종가, 최근 5거래일 외국인 수급')
  await p
    .locator('.ai-notice')
    .getByText(/조회값과 다른 수치/)
    .waitFor()
  assert.deepEqual(
    prefetch.map((q) => [q.kind, q.count]),
    [
      ['candles', 60],
      ['flows', 5],
    ],
  )
  assert.equal(data.find((d) => d.kind === 'candles').result.metrics.close, 75300)
  assert.equal(data.find((d) => d.kind === 'flows').result.totals.foreign, 2183)
  assert.equal(await p.locator('.pane[data-kind=chart]').count(), 1)
  const details = chat(p).locator('.ai-checks')
  assert.match(await details.locator('summary').innerText(), /일치 4 · 불일치 1 · 확인 필요 1/)
  await details.locator('summary').click()
  assert.match(await details.locator('.mismatch').innerText(), /RSI\(14\) 71.63[\s\S]*70.63338/)
  await button(details.locator('.mismatch'), '근거 1 보기').click()
  const dialog = p.getByRole('dialog', { name: '근거 1' })
  await dialog.getByText(/자동 · 삼성전자 · 시세 이력/).waitFor()
  assert.match(await dialog.locator('.ai-source-values').innerText(), /75,300원/)
  await p.keyboard.press('Escape')
  await chat(p)
    .locator('.ai-missing')
    .getByText(/근거 16 미확인/)
    .waitFor()
  await button(chat(p).locator('.ai-caption'), '근거 1 보기').click()
  await dialog.waitFor()
  await p.keyboard.press('Escape')
  await button(chat(p).getByRole('table', { name: '지표' }), '근거 1 보기').click()
  await dialog.waitFor()
  await p.keyboard.press('Escape')
  const sources = chat(p).locator('.chat-sources')
  await sources.locator('summary').click()
  await sources.getByText(/일봉 60개 · 2026-\d\d-\d\d ~ 2026-11-30/).click()
  await button(dialog, '근거 1 닫기').click()
  await button(chat(p), '보고서로 열기').click()
  const report = p.locator('.ai-report')
  await report.locator('.ai-checks.conflict').waitFor()
  await p.reload()
  await button(report.locator('.ai-markdown'), '근거 2 보기').click()
  const flow = p.getByRole('dialog', { name: '근거 2' })
  await flow.getByText(/5거래일 · 순매수 억 원/).waitFor()
  await flow.getByText(/외국인 합계 2,183억 원/).waitFor()
  await flow.getByText(/2026-11-30 외국인 보유율/).waitFor()
  await flow.getByText(/1거래일 · -373억 원/).waitFor()
  await p.keyboard.press('Escape')
  await button(report.locator('.ai-markdown'), '근거 1 보기').click()
  await dialog.getByText(/답변과 대조한 항목/).waitFor()
  await p.keyboard.press('Escape')
  await button(chat(p).locator('.ai-markdown'), '근거 1 보기').click()
  await button(dialog, '회사정보 열기').click()
  await p.locator('.pane[data-kind=company]').waitFor()
})
