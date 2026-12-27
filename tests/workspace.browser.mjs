import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'
import { chartPng } from './fixtures/chart-png.mjs'
import { preview } from 'vite'
import { anchorCount, drawingKinds, hasText, tools } from '../src/chart/drawings/model.ts'
import { storageKey } from '../src/workspace/storage.ts'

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

async function openPage(t) {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  const errors = []
  const url = server.resolvedUrls.local[0]
  page.on('pageerror', (error) => errors.push(error.message))
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text())
  })
  page.on('request', (request) => {
    if (!request.url().startsWith(url)) errors.push(request.url())
  })
  t.after(async () => {
    await page.close()
    assert.deepEqual(errors, [])
  })
  page.setDefaultTimeout(4000)
  await page.goto(url + '?demo=1')
  await page.locator('.desk').waitFor()
  return page
}

const button = (area, name) => area.getByRole('button', { name, exact: true })
const chart = (p) => p.locator('.pane[data-kind=chart]').first()
const company = (p) => p.locator('.pane[data-kind=company]').first()
const search = (area, name) => area.getByRole('combobox', { name: name + ' 종목 검색' })
const firstChart = (p) => search(chart(p), '차트')
async function typeStock(input, query) {
  await input.click()
  await input.fill(query)
  await input.press('Enter')
}
async function drag(p, source, a, b) {
  const rect = await source.boundingBox()
  assert.ok(rect)
  await p.mouse.move(rect.x + a[0], rect.y + a[1])
  await p.mouse.down()
  await p.mouse.move(rect.x + b[0], rect.y + b[1], { steps: 7 })
  await p.mouse.up()
}
async function readState(p) {
  return p.evaluate((key) => JSON.parse(localStorage.getItem(key)), storageKey)
}
async function chooseDrawing(p, label) {
  await button(p, '모든 드로잉 도구').click()
  await button(p.locator('.drawing-library'), label).click()
}
async function splitActiveChart(p, edge) {
  const target = chart(p).locator('.pane-content')
  const { width, height } = await target.boundingBox()
  await chart(p)
    .locator('.tab.is-active .tab-main')
    .dragTo(target, {
      targetPosition: {
        x: width * (edge === 'right' ? 0.92 : 0.5),
        y: height * (edge === 'bottom' ? 0.92 : 0.5),
      },
    })
}

test('앱 상단에 통합 검색이 없고 각 종목 선택, 복제 및 테마가 독립적으로 유지된다', async (t) => {
  const p = await openPage(t)
  assert.equal(await p.title(), 'StockDeck · 투자 워크스페이스')
  assert.equal(await p.locator('.brand').innerText(), 'StockDeck')
  assert.ok(await p.locator('.brand img').evaluate((img) => img.naturalWidth > 0))
  assert.equal(await p.locator('header input, aside').count(), 0)
  const companySearch = search(company(p), '회사정보')
  await typeStock(companySearch, '네이버')
  assert.equal(await companySearch.inputValue(), 'NAVER')
  assert.equal(await firstChart(p).inputValue(), '삼성전자')
  await button(chart(p), '창 메뉴').click()
  assert.deepEqual(await p.locator('.popup .menu-item').allTextContents(), ['탭 복제', '탭 닫기'])
  await button(p, '탭 복제').click()
  assert.equal(await chart(p).locator('.tab').count(), 2)
  assert.equal(await p.locator('.pane').count(), 3)
  await typeStock(firstChart(p), '000660')
  assert.equal(await firstChart(p).inputValue(), 'SK하이닉스')
  assert.equal(await companySearch.inputValue(), 'NAVER')
  await button(p, '라이트 모드').click()
  await p.reload()
  await firstChart(p).waitFor()
  assert.equal(await p.locator('html').getAttribute('data-theme'), 'light')
  assert.equal(await firstChart(p).inputValue(), 'SK하이닉스')
  assert.equal(await companySearch.inputValue(), 'NAVER')
  await chart(p).getByRole('tab', { name: '삼성전자 · 일봉', exact: true }).click()
  assert.equal(await firstChart(p).inputValue(), '삼성전자')
  await firstChart(p).click()
  await firstChart(p).fill('없는종목')
  await p.getByText('일치하는 종목이 없어요.').waitFor()
  await p.keyboard.press('Escape')
  assert.equal(await firstChart(p).inputValue(), '삼성전자')
})

test('플러스 메뉴, 분할·합치기, 최대화, 크기 변경과 닫기', async (t) => {
  const p = await openPage(t)
  const panes = p.locator('.pane')
  const tabs = p.locator('.tab-main')
  await button(p, '창 추가').click()
  assert.deepEqual(await p.locator('.add-popup button').allTextContents(), [
    '차트',
    '회사정보',
    'AI 채팅',
  ])
  await button(p, '차트').click()
  assert.equal(await panes.count(), 3)
  assert.equal(await chart(p).locator('.tab').count(), 2)
  await splitActiveChart(p, 'right')
  assert.equal(await panes.count(), 4)
  const before = (await chart(p).boundingBox()).width
  await tabs.nth(1).dragTo(panes.first(), { targetPosition: { x: 200, y: 400 } })
  assert.equal(await panes.count(), 3)
  assert.equal(await tabs.count(), 4)
  assert.ok((await chart(p).boundingBox()).width > before)
  await tabs.nth(1).dragTo(chart(p), { targetPosition: { x: 850, y: 300 } })
  assert.equal(await panes.count(), 4)
  await tabs.first().dblclick()
  assert.equal(await panes.count(), 1)
  await button(p, '창 복원').click()
  await button(p, '레이아웃').click()
  await button(p, '기본 배치로 정리').click()
  const width = (await chart(p).boundingBox()).width
  await drag(p, p.getByRole('separator', { name: '창 너비 조절' }), [2, 60], [-80, 60])
  assert.ok((await chart(p).boundingBox()).width < width - 50)
  await button(p, '레이아웃').click()
  await button(p, '한 그룹에 모으기').click()
  assert.equal(await panes.count(), 1)
  assert.equal(await tabs.count(), 4)
  for (let i = 0; i < 4; i++) await p.locator('.tab-close').first().click()
  assert.equal(await panes.count(), 0)
  await button(p.locator('header'), '창 추가').click()
  await button(p, '회사정보').click()
  assert.equal(await company(p).count(), 1)
})

test('차트 그리기, 지표 편집, 확대, 이전 구간 이동과 복원', async (t) => {
  const p = await openPage(t)
  const plot = p.locator('canvas[tabindex]')
  await button(p, '추세선').click()
  await drag(p, plot, [140, 280], [530, 142])
  await button(p, '수평선').click()
  await plot.click({ position: { x: 100, y: 230 } })
  await button(p, '실행 취소').click()
  await button(p, '커서 · 이동').click()
  await button(p, '보조지표').click()
  await p.getByRole('checkbox', { name: '이동평균 수렴·확산' }).click()
  await button(p, '상대강도지수 설정').click()
  await p.getByRole('spinbutton', { name: '기간' }).fill('9')
  await button(p, '적용').click()
  await p.keyboard.press('Escape')
  await p.locator('.band-label').filter({ hasText: 'RSI 9' }).waitFor()
  await p.locator('.band-label').filter({ hasText: 'MACD' }).waitFor()
  await button(p, '차트 확대').click()
  await drag(p, plot, [120, 110], [205, 110])
  await p.reload()
  await plot.waitFor()
  const state = await readState(p)
  const data = state.panels['tab-chart']
  assert.ok(data.count < 120)
  assert.ok(data.offset > 0)
  assert.equal(data.drawings.length, 1)
  assert.equal(data.drawings[0].kind, 'trend')
  assert.equal(data.studies.length, 4)
  assert.deepEqual(data.studies.find((s) => s.key === 'rsi').periods, [9])
  await button(p, '주').click()
  assert.equal(await button(p, '현재 차트 도형 모두 삭제').isDisabled(), true)
  await button(p, '일').click()
  assert.equal(await button(p, '현재 차트 도형 모두 삭제').isEnabled(), true)
  await button(p, '현재 차트 도형 모두 삭제').click()
  assert.equal(await button(p, '현재 차트 도형 모두 삭제').isDisabled(), true)
})

test('회사정보 탭에서 방향키로 계속 이동하고 선택한 항목을 맨 위부터 본다', async (t) => {
  const p = await openPage(t)
  const area = company(p)
  const focused = area.locator('[role="tab"][aria-selected="true"]:focus')
  await area.getByRole('tab', { name: '개요' }).focus()
  await p.keyboard.press('ArrowRight')
  assert.equal(await focused.innerText(), '지표 추이')
  const scroll = area.locator('.company-scroll')
  await scroll.evaluate((el) => el.scrollTo(0, 250))
  assert.ok(await scroll.evaluate((el) => el.scrollTop > 0))
  await p.keyboard.press('ArrowRight')
  assert.equal(await focused.innerText(), '기업정보')
  assert.equal(await scroll.evaluate((el) => el.scrollTop), 0)
  await p.keyboard.press('End')
  assert.equal(await focused.innerText(), '뉴스·공시')
  await p.keyboard.press('ArrowRight')
  assert.equal(await focused.innerText(), '개요')
  await p.keyboard.press('ArrowLeft')
  assert.equal(await focused.innerText(), '뉴스·공시')
  await p.keyboard.press('Home')
  assert.equal(await focused.innerText(), '개요')
})

test('회사정보 섹션과 종목을 오갈 때 탭 포커스·고정일·조건·스크롤을 따로 복원한다', async (t) => {
  const p = await openPage(t)
  const area = company(p)
  const trends = area.locator('.indicators')
  const tab = area.getByRole('tab', { name: '지표 추이', exact: true })
  await tab.click()
  await button(trends, '1년').click()
  await trends.getByLabel('지표 묶음').selectOption('성장성')
  await button(trends, '지표 설정').click()
  await trends.getByLabel('손익 기준').selectOption('연간')
  await button(trends, '지표 설정').click()
  await button(trends, '이전 거래일').click()
  const label = trends.locator('.ind-date b')
  const pinned = await label.textContent()
  await tab.focus()
  const scroll = area.locator('.company-scroll')
  const top = await scroll.evaluate(async (el) => {
    el.scrollTop = 230
    await new Promise(requestAnimationFrame)
    return el.scrollTop
  })
  assert.ok(top > 0)
  await p.keyboard.press('ArrowRight')
  assert.equal(await scroll.evaluate((el) => el.scrollTop), 0)
  await p.keyboard.press('ArrowLeft')
  assert.ok(await tab.evaluate((el) => el === document.activeElement))
  assert.equal(await scroll.evaluate((el) => el.scrollTop), top)
  await typeStock(search(area, '회사정보'), '000660')
  assert.equal(await trends.getByLabel('지표 묶음').inputValue(), '핵심 지표')
  assert.equal(await button(trends, '3년').getAttribute('aria-pressed'), 'true')
  assert.equal(await button(trends, '고정 해제').count(), 0)
  await typeStock(search(area, '회사정보'), '005930')
  assert.equal(await label.textContent(), pinned)
  assert.equal(await button(trends, '1년').getAttribute('aria-pressed'), 'true')
  assert.equal(await trends.getByLabel('지표 묶음').inputValue(), '성장성')
  assert.equal(await trends.getByLabel('손익 기준').inputValue(), '연간')
  assert.equal(await scroll.evaluate((el) => el.scrollTop), top)
})

test('회사정보에서 재무·수급과 모의 공시를 살펴보고 같은 종목 차트를 연다', async (t) => {
  const p = await openPage(t)
  await typeStock(search(company(p), '회사정보'), 'ㅅㅌㄹㅇ')
  assert.equal(await search(company(p), '회사정보').inputValue(), '셀트리온')
  await p.getByRole('tab', { name: '재무', exact: true }).click()
  await button(p, '영업이익').click()
  assert.equal(await company(p).locator('tbody tr').count(), 4)
  await p.getByRole('tab', { name: '수급', exact: true }).click()
  await button(p, '20일').click()
  assert.equal(await company(p).locator('tbody tr').count(), 20)
  await p.getByRole('tab', { name: '뉴스·공시', exact: true }).click()
  await company(p).locator('summary').first().click()
  assert.equal(await company(p).locator('details[open]').count(), 1)
  await button(p, '차트 열기').click()
  assert.equal(await search(p, '차트').count(), 2)
  assert.equal(await search(p, '차트').last().inputValue(), '셀트리온')
})

test('AI 연결을 확인했어도 전송이 실패하면 오류와 초안을 탭별로 보존한다', async (t) => {
  const p = await openPage(t)
  await p.route('**/api/v1/chat/status', (route) => route.fulfill({ json: { provider: 'codex' } }))
  await p.route('**/api/v1/chat', (route) => route.fulfill({ json: { message: '연결 없음' } }))
  await p.reload()
  await p.getByText('Codex', { exact: true }).waitFor()
  const chat = p.locator('.pane[data-kind=chat]')
  const input = p.getByRole('textbox', { name: 'AI 메시지' })
  assert.equal(await chat.getByRole('combobox').count(), 0)
  for (const question of ['SK하이닉스 재무 분석', '백테스트 해줘']) {
    await input.fill(question)
    await input.press('Enter')
    await chat.getByRole('log', { name: '대화' }).getByText(question, { exact: true }).waitFor()
    await chat
      .locator('.exchange')
      .last()
      .getByText(/연결 없음/)
      .waitFor()
    assert.equal(await input.inputValue(), question)
  }
  await input.fill('작성 중인 질문')
  await button(chat, '탭 추가').click()
  await button(p, 'AI 채팅').click()
  assert.equal(await input.inputValue(), '')
  await input.fill('hello')
  await input.press('Enter')
  await p.reload()
  await chat.locator('.tab-main').first().click()
  assert.equal(await input.inputValue(), '작성 중인 질문')
  assert.equal(await chat.locator('.exchange').count(), 2)
})

test('좁은 화면에서도 도구와 탭 목록이 화면 안에 남고 넓히면 배치가 유지된다', async (t) => {
  const p = await openPage(t)
  for (const width of [1280, 800, 390, 320]) {
    await p.setViewportSize({ width, height: 740 })
    await p.waitForFunction(
      (compact) => document.querySelectorAll('.pane').length === (compact ? 1 : 3),
      width <= 760,
    )
    const overflow = await p
      .locator('.chart-panel,.chart-tools,.desk,.topbar')
      .evaluateAll((els) =>
        els.filter((el) => el.scrollWidth > el.clientWidth + 1).map((el) => el.className),
      )
    assert.deepEqual(overflow, [])
  }
  await button(p, '열린 탭 목록').click()
  await p.locator('.popup .menu-item').last().click()
  await p.getByRole('textbox', { name: 'AI 메시지' }).waitFor()
  await p.setViewportSize({ width: 1366, height: 768 })
  await p.locator('.pane').nth(2).waitFor()
})

test('영역 위아래와 좌우 가장자리에는 해당 방향의 창을 만든다', async (t) => {
  const p = await openPage(t)
  for (const [x, y, axis, side] of [
    [0.5, 0.06, 'column', 'first'],
    [0.5, 0.94, 'column', 'second'],
    [0.09, 0.5, 'row', 'first'],
    [0.91, 0.5, 'row', 'second'],
  ]) {
    const target = chart(p).locator('.pane-content')
    const { width, height } = await target.boundingBox()
    await company(p)
      .locator('.tab-main')
      .dragTo(target, { targetPosition: { x: x * width, y: y * height } })
    await p.waitForFunction(
      ({ key, axis, side }) => {
        const state = JSON.parse(localStorage.getItem(key))
        const pair = state?.layout.first
        return pair?.axis === axis && pair[side].active === 'tab-company'
      },
      { key: storageKey, axis, side },
    )
    await button(p, '레이아웃').click()
    await button(p, '기본 배치로 정리').click()
  }
})

async function brokenWorkspace(t) {
  const p = await openPage(t)
  await p.waitForFunction((key) => !!localStorage.getItem(key), storageKey)
  const state = await readState(p)
  state.theme = 'light'
  state.panels['tab-chat'].draft = '복구할 내용'
  state.panels['tab-company'].stock = '999999'
  const raw = JSON.stringify(state)
  await p.addInitScript(
    ([key, raw]) => {
      if (!sessionStorage.getItem('seeded')) {
        localStorage.setItem(key, raw)
        sessionStorage.setItem('seeded', '1')
      }
    },
    [storageKey, raw],
  )
  return { p, raw }
}

test('실패한 탭을 다시 지정해도 미전송 초안과 최초 원본을 계속 보관한다', async (t) => {
  const { p, raw } = await brokenWorkspace(t)
  const key = storageKey + '.recovery.1'
  for (let i = 0; i < 2; i++) {
    await p.reload()
    await p.getByText(/별도로 보관/).waitFor()
    assert.equal(await p.evaluate((key) => localStorage.getItem(key), key), raw)
    assert.equal(
      await p.evaluate((key) => localStorage.getItem(key), storageKey + '.recovery.2'),
      null,
    )
    assert.equal(await p.evaluate((key) => localStorage.getItem(key), storageKey), raw)
  }
  const pending = p.waitForEvent('download')
  await button(p, '원본 내보내기').click()
  const { readFile } = await import('node:fs/promises')
  assert.equal(await readFile(await (await pending).path(), 'utf8'), raw)
  await typeStock(p.getByRole('combobox', { name: '회사정보 복구 종목 검색' }), 'NAVER')
  await button(p, '작업공간 열기').click()
  await p.locator('.desk').waitFor()
  await p.evaluate(() => window.dispatchEvent(new Event('pagehide')))
  const saved = await readState(p)
  assert.equal(saved.panels['tab-company'].stock, '035420')
  assert.equal(saved.panels['tab-chat'].draft, '복구할 내용')
  assert.equal(saved.theme, 'light')
  await p.reload()
  await p.locator('.desk').waitFor()
  assert.equal(await p.evaluate((key) => localStorage.getItem(key), key), raw)
})

test('복구 사본 저장이 거부되면 pagehide에서도 초기 원본을 덮지 않는다', async (t) => {
  const { p, raw } = await brokenWorkspace(t)
  await p.addInitScript(() => {
    const save = Storage.prototype.setItem
    Storage.prototype.setItem = function (key, value) {
      if (key.includes('.recovery.')) throw new DOMException('Full', 'QuotaExceededError')
      save.call(this, key, value)
    }
  })
  await p.reload()
  await button(p, '이 탭 닫기').click()
  await button(p, '저장 없이 열기').click()
  await p.getByText('저장 불가 · 현재 창에서만 유지').waitFor()
  await p.evaluate(() => window.dispatchEvent(new Event('pagehide')))
  assert.equal(await p.evaluate((key) => localStorage.getItem(key), storageKey), raw)
})

test('브라우저가 저장소를 차단해도 탭과 종목 검색을 쓸 수 있다', async (t) => {
  const p = await openPage(t)
  await p.addInitScript(() => {
    Object.defineProperty(window, 'localStorage', {
      get() {
        throw new DOMException('Blocked', 'SecurityError')
      },
    })
  })
  await p.reload()
  await p.getByText('저장 불가 · 현재 창에서만 유지').waitFor()
  await typeStock(firstChart(p), '현대차')
  assert.equal(await firstChart(p).inputValue(), '현대차')
  await button(chart(p), '탭 추가').click()
  await button(p, '회사정보').click()
  assert.equal(await search(company(p), '회사정보').inputValue(), '현대차')
})

test('노트북에서 차트를 위아래로 나눠도 지표와 하단 도구가 보인다', async (t) => {
  const p = await openPage(t)
  await p.setViewportSize({ width: 1366, height: 768 })
  await button(chart(p), '탭 추가').click()
  assert.deepEqual(await p.locator('.add-popup button').allTextContents(), [
    '차트',
    '회사정보',
    'AI 채팅',
  ])
  await button(p, '차트').click()
  assert.equal(await p.locator('[data-kind=chart]').count(), 1)
  await splitActiveChart(p, 'bottom')
  const panes = p.locator('[data-kind=chart] .pane-content')
  assert.equal(await panes.count(), 2)
  for (const pane of await panes.all()) {
    await pane.locator('.band-label').filter({ hasText: 'RSI 14' }).waitFor()
    assert.ok(await pane.evaluate((el) => el.scrollHeight <= el.clientHeight + 1))
  }
})

test('최신 봉을 지나 반복해서 끌어도 마지막 봉과 배율을 유지한다', async (t) => {
  const p = await openPage(t)
  const plot = p.locator('canvas[tabindex]')
  const { width } = await plot.boundingBox()
  const inner = width - 78
  const time = async (x) => {
    await plot.hover({ position: { x: inner * x, y: 170 } })
    return Number(await p.locator('.price-plot').getAttribute('data-cursor-time'))
  }
  const beyond = () => drag(p, plot, [inner * 0.85, 180], [inner * 0.1, 180])
  const latest = await time(0.999)
  assert.equal(await time(0.975), latest)
  const near = await time(0.95)
  assert.ok(near < latest)
  await beyond()
  await beyond()
  assert.equal(await time(0.999), latest)
  assert.equal(await time(0.95), near)
  assert.ok((await time(0.88)) < (await time(0.99)))
  await button(p, '전체 기간 보기').click()
  assert.ok((await time(0.95)) < (await time(0.99)))
  await beyond()
  await button(p, '차트 확대').click()
  assert.ok((await time(0.95)) < (await time(0.99)))
  await button(p, '최신 봉으로 초기화').click()
  await beyond()
  await p.reload()
  await plot.waitFor()
  assert.ok((await time(0.95)) < (await time(0.99)))
  assert.equal((await readState(p)).panels['tab-chart'].display.padding, undefined)
})

test('버튼·휠·시간 축으로 끝까지 축소하고 새로고침과 구간 분석에서도 전체 이력을 유지한다', async (t) => {
  const p = await openPage(t)
  const plot = p.locator('canvas[tabindex]')
  const out = button(p, '차트 축소')
  const all = button(p, '전체 기간 보기')
  const range = p.locator('.chart-range')
  const full = async (dates) => {
    await p.getByText(dates, { exact: true }).waitFor()
    assert.ok(await out.isDisabled())
    assert.equal(await all.getAttribute('aria-pressed'), 'true')
  }

  await button(p, '240봉').click()
  for (let i = 0; i < 15 && (await out.isEnabled()); i++) await out.click()
  const daily = '2016.12.13 – 2026.11.30'
  await full(daily)
  await p.reload()
  await full(daily)
  assert.equal((await readState(p)).panels['tab-chart'].count, 2600)

  await button(p, '차트 확대').click()
  assert.ok(await out.isEnabled())
  await plot.hover({ position: { x: 300, y: 230 } })
  const before = await range.textContent()
  await p.mouse.wheel(0, 120)
  await p.waitForFunction(
    (date) => document.querySelector('.chart-range').textContent !== date,
    before,
  )
  await p.mouse.wheel(0, 120)
  await full(daily)

  await button(p, '5분').click()
  await button(p, '240봉').click()
  const { width, height } = await plot.boundingBox()
  await drag(p, plot, [40, height - 10], [width - 110, height - 10])
  const intraday = '2026.10.06 09:00 – 2026.11.30 15:29'
  await full(intraday)
  await button(p, '최신 봉으로 초기화').click()
  assert.ok(await out.isEnabled())
  await all.click()
  await full(intraday)
  await button(p, '현재 구간 백테스트').click()
  await p.getByText(/5분봉 3120개 · 40거래일/).waitFor()
})

test('차트 유형·좌표·우클릭, 전체 화면, PNG 내보내기와 저장 차트 적용', async (t) => {
  const p = await openPage(t)
  const plot = p.locator('canvas[tabindex]')
  const state = async () => {
    await p.evaluate(() => window.dispatchEvent(new Event('pagehide')))
    return (await readState(p)).panels['tab-chart']
  }
  await button(p, '차트 설정').click()
  await button(p, '영역').click()
  await button(p, '로그').click()
  await button(p, '적용').click()
  const r = await plot.boundingBox()
  await drag(p, plot, [r.width - 45, 250], [r.width - 45, 140])
  assert.ok((await state()).display.yZoom > 1)
  await drag(p, plot, [250, r.height - 12], [190, r.height - 12])
  assert.ok((await state()).count < 120)
  await button(p, '차트 전체 화면').click()
  await button(p, '전체 화면 종료').waitFor()
  await button(p, '주').click()
  assert.ok(await p.evaluate(() => !!document.fullscreenElement))
  await typeStock(firstChart(p), 'NAVER')
  assert.ok(await p.evaluate(() => !!document.fullscreenElement))
  await typeStock(firstChart(p), '삼성전자')
  await button(p, '일').click()
  await button(p, '날짜로 이동').click()
  await p.getByLabel('이동할 날짜').fill('2025-11-19')
  await button(p, '이동').click()
  assert.ok((await state()).offset > 120)
  await button(p, '전체 화면 종료').click()
  await button(p, '차트 전체 화면').waitFor()
  await plot.click({ button: 'right', position: { x: 220, y: 165 } })
  await button(p, '이 가격에 수평선').click()
  assert.equal((await state()).drawings.length, 1)
  await button(p, '차트 메뉴').click()
  const pending = p.waitForEvent('download', { timeout: 15000 })
  await button(p, 'PNG로 저장').click()
  const file = await pending
  assert.ok(file.suggestedFilename().endsWith('.png'))
  const { readFile } = await import('node:fs/promises')
  const bytes = await readFile(await file.path())
  assert.equal(bytes.subarray(1, 4).toString(), 'PNG')
  assert.ok(bytes.length > 5000)
  const charts = async () => {
    await button(p, '차트 메뉴').click()
    await button(p, '차트 저장 · 불러오기').click()
  }
  await charts()
  await p.getByPlaceholder('차트 이름').fill('복원 시험')
  await button(p, '저장').click()
  await p.keyboard.press('Escape')
  await typeStock(firstChart(p), '현대차')
  await charts()
  await button(p, '복원 시험').click()
  assert.equal(await firstChart(p).inputValue(), '삼성전자')
  assert.equal((await state()).display.type, '영역')
})

test('한 번 고른 도구로 연속 작도하고 실행 취소와 선택 해제 뒤에도 계속 그린다', async (t) => {
  const p = await openPage(t)
  const plot = p.locator('canvas[tabindex]')
  const active = async (name) =>
    assert.equal(await button(p, name).getAttribute('aria-pressed'), 'true')
  const point = (x, y) => plot.click({ position: { x, y } })
  await button(p, '추세선').click()
  await drag(p, plot, [120, 260], [265, 154])
  await active('추세선')
  await button(p, '도형 선택 해제').click()
  await active('추세선')
  await point(290, 200)
  await point(400, 244)
  await p.keyboard.press('Control+z')
  await active('추세선')
  await p.keyboard.press('Control+Shift+z')
  await active('추세선')
  await point(570, 218)
  await p.keyboard.press('Escape')
  await active('커서 · 이동')
  await button(p, '수평선').click()
  await point(180, 180)
  await point(210, 202)
  await active('수평선')
  await button(p, '수평선').click()
  await active('커서 · 이동')
  await button(p, '텍스트').click()
  for (const [x, text] of [
    [170, '첫째'],
    [384, '둘째'],
  ]) {
    await point(x, 279)
    await p.getByLabel('도형 내용').fill(text)
    await button(p, '적용').click()
    await active('텍스트')
  }
  await button(p, '커서 · 이동').click()
  await active('커서 · 이동')
  await drag(p, plot, [310, 121], [411, 121])
  await p.reload()
  await plot.waitFor()
  const data = (await readState(p)).panels['tab-chart']
  assert.ok(data.offset > 0)
  assert.deepEqual(
    data.drawings.map((d) => d.kind),
    ['trend', 'trend', 'horizontal', 'horizontal', 'text', 'text'],
  )
})

test('그리기 도구 전체를 마우스로 사용하고 새로고침 후 레이어와 주석을 복원한다', async (t) => {
  const p = await openPage(t)
  const plot = p.locator('canvas[tabindex]')
  for (const kind of drawingKinds) {
    await chooseDrawing(p, tools[kind])
    const points = kind === 'polygon' ? 4 : anchorCount(kind)
    if (points === 2) {
      await drag(p, plot, [185, 266], [426, 150])
    } else {
      for (let i = 0; i < points; i++) {
        await plot.click({ position: { x: 180 + i * 75, y: 244 - i * 3 - (i % 2) * 84 } })
      }
      if (kind === 'polygon') await p.keyboard.press('Enter')
      if (hasText(kind)) {
        await p.getByLabel('도형 내용').fill('차트 ' + tools[kind])
        await button(p, '적용').click()
      }
    }
    assert.equal(await button(p, '커서 · 이동').getAttribute('aria-pressed'), 'false', tools[kind])
    await p.keyboard.press('Escape')
    assert.equal(await button(p, '커서 · 이동').getAttribute('aria-pressed'), 'true', tools[kind])
  }
  await p.reload()
  await button(p, '도형 레이어').click()
  assert.equal(await p.locator('.layer-row').count(), drawingKinds.length)
  const drawings = (await readState(p)).panels['tab-chart'].drawings
  assert.deepEqual(
    drawings.map((d) => d.kind),
    drawingKinds,
  )
  for (const d of drawings) {
    if (hasText(d.kind)) assert.equal(d.text, '차트 ' + tools[d.kind])
  }
})

test('Anchored VWAP 검색, 연속 배치와 기준일 편집, 종목별 복원 및 마지막 봉 선택', async (t) => {
  const p = await openPage(t)
  const plot = p.locator('canvas[tabindex]')
  const labels = p.locator('.avwap-label')
  await button(p, '보조지표').click()
  await p.getByLabel('지표 검색').fill('avwap')
  await p.getByRole('button', { name: /Anchored VWAP.*시작 봉/ }).click()
  assert.equal(await button(p, 'Anchored VWAP').getAttribute('aria-pressed'), 'true')
  const { width } = await plot.boundingBox()
  const margin = { x: width - 84, y: 155 }
  await plot.click({ position: { x: width - 36, y: 155 } })
  assert.equal(await labels.count(), 0)
  for (const x of [250, 416]) await plot.click({ position: { x, y: 235 } })
  assert.equal(await labels.count(), 2)
  assert.equal(
    new Set(await labels.locator('b').evaluateAll((items) => items.map((v) => v.style.color))).size,
    2,
  )
  await p.keyboard.press('Escape')
  await plot.hover({ position: { x: 110, y: 146 } })
  assert.deepEqual(await labels.locator('b').allTextContents(), ['—', '—'])
  await labels.first().locator('button').click()
  const input = p.getByLabel('Anchored VWAP 기준 봉')
  await input.fill('2026-11-29')
  assert.ok(await button(p, '적용').isDisabled())
  await input.fill('2026-08-20')
  await p.getByLabel('스타일 굵기').selectOption('3')
  await p.getByLabel('모든 봉 주기에서 표시').check()
  await button(p, '적용').click()
  await p.mouse.move(150, 15)
  const { getBars } = await import('../src/market/mock.ts')
  const { samsung } = await import('../src/market/catalog.ts')
  const data = getBars(samsung).filter((b) => b.time >= Date.UTC(2026, 7, 20))
  const expected =
    data.reduce((total, b) => total + ((b.high + b.low + b.close) * b.volume) / 3, 0) /
    data.reduce((total, b) => total + b.volume, 0)
  const value = expected.toLocaleString('ko-KR', { maximumFractionDigits: 2 })
  await labels.first().getByText(value).waitFor()
  await button(p, '30봉').click()
  await labels.first().getByText(value).waitFor()
  await plot.click({ position: margin, button: 'right' })
  assert.ok(await button(p, '여기서 Anchored VWAP 시작').isEnabled())
  await p.keyboard.press('Escape')
  await button(p, '주').click()
  assert.equal(await labels.count(), 1)
  await button(p, '일').click()
  await typeStock(firstChart(p), 'NAVER')
  assert.equal(await labels.count(), 0)
  await typeStock(firstChart(p), '삼성전자')
  await p.reload()
  await labels.first().getByText(value).waitFor()
  assert.equal(await labels.count(), 2)
  const first = (await readState(p)).panels['tab-chart'].drawings[0]
  assert.equal(first.width, 3)
  assert.equal(first.start.time, Date.UTC(2026, 7, 20))
})

test('AVWAP을 실제로 그린 시작점에서 끌어 옮기고 실행 취소와 재실행 후 PNG로 내보낸다', async (t) => {
  const p = await openPage(t)
  const plot = p.locator('canvas[tabindex]')
  const label = p.locator('.avwap-label')
  await button(p, 'Anchored VWAP').click()
  await plot.click({ position: { x: 246, y: 230 } })
  await p.keyboard.press('Escape')
  await p.mouse.move(600, 20)
  // 투명 드로잉 캔버스에서 실제 선의 왼쪽 끝을 찾는다.
  const start = await plot.evaluate((canvas) => {
    const { width, height } = canvas
    const pixels = canvas.getContext('2d').getImageData(0, 0, width, height).data
    for (let x = 0; x < width; x++) {
      for (let y = 0; y < height; y++) {
        if (pixels[(y * width + x) * 4 + 3] > 150)
          return [x / devicePixelRatio + 3, y / devicePixelRatio]
      }
    }
  })
  assert.ok(start && Math.abs(start[0] - 246) < 6)
  const before = await label.textContent()
  await drag(p, plot, start, [430, 235])
  await p.mouse.move(600, 20)
  const moved = await label.textContent()
  assert.notEqual(moved, before)
  await button(p, '실행 취소').click()
  assert.equal(await label.textContent(), before)
  await button(p, '다시 실행').click()
  assert.equal(await label.textContent(), moved)

  await button(p, '차트 메뉴').click()
  const download = p.waitForEvent('download', { timeout: 15000 })
  await button(p, 'PNG로 저장').click()
  const { readFile } = await import('node:fs/promises')
  const bytes = await readFile(await (await download).path())
  // PNG 생성이 180ms 자동 저장보다 빠를 수 있다.
  await p.waitForFunction(
    (key) => !!JSON.parse(localStorage.getItem(key))?.panels['tab-chart']?.drawings[0]?.color,
    storageKey,
  )
  const color = (await readState(p)).panels['tab-chart'].drawings[0].color
  const count = await p.evaluate(
    async ({ bytes, color }) => {
      const image = await createImageBitmap(
        new Blob([Uint8Array.from(atob(bytes), (s) => s.charCodeAt(0))], { type: 'image/png' }),
      )
      const c = new OffscreenCanvas(image.width, image.height).getContext('2d')
      c.drawImage(image, 0, 0)
      const rgba = c.getImageData(0, 0, image.width, image.height).data
      const rgb = Number.parseInt(color.slice(1), 16)
      let matches = 0
      for (let i = 0; i < rgba.length; i += 4) {
        if (((rgba[i] << 16) | (rgba[i + 1] << 8) | rgba[i + 2]) === rgb) matches++
      }
      return matches
    },
    { bytes: bytes.toString('base64'), color },
  )
  assert.ok(count > 50)
})

test('분봉 차트 우클릭으로 AVWAP을 시작하고 한국 시간 기준 봉과 표시를 변경한다', async (t) => {
  const p = await openPage(t)
  const plot = p.locator('canvas[tabindex]')
  await button(p, '5분').click()
  await plot.click({ button: 'right', position: { x: 208, y: 195 } })
  await button(p, '여기서 Anchored VWAP 시작').click()
  await button(p, '선택 도형 편집').click()
  const input = p.getByLabel('Anchored VWAP 기준 봉')
  await input.fill('2026-11-27T15:24')
  assert.ok(await button(p, '적용').isDisabled())
  await input.fill('2026-11-27T15:25')
  await button(p, '적용').click()
  const caption = button(p, 'AVWAP 11.27 15:25')
  await caption.waitFor()
  await button(p, '도형 레이어').click()
  await button(p, 'Anchored VWAP 1 숨기기').click()
  assert.equal(await p.locator('.avwap-label').count(), 0)
  await button(p, 'Anchored VWAP 1 표시').click()
  await p.keyboard.press('Escape')
  await caption.waitFor()
  await p.reload()
  await caption.waitFor()
  const line = (await readState(p)).panels['tab-chart'].drawings[0]
  assert.equal(line.start.time, Date.UTC(2026, 10, 27, 6, 25))
})

test('도형의 다점 입력, 다중 선택, 복제·취소, 잠금과 주기 간 표시', async (t) => {
  const p = await openPage(t)
  const plot = p.locator('canvas[tabindex]')
  const point = (x, y) => plot.click({ position: { x, y } })
  await chooseDrawing(p, '평행 채널')
  await point(130, 255)
  await point(260, 188)
  await point(275, 258)
  await button(p, '선택 도형 편집').click()
  await p.getByLabel('모든 봉 주기에서 표시').check()
  await button(p, '적용').click()
  await chooseDrawing(p, '다각형')
  await point(480, 242)
  await point(550, 163)
  await point(680, 266)
  await p.keyboard.press('Enter')
  await plot.click({ position: { x: 130, y: 255 }, modifiers: ['Shift'] })
  await p.locator('.drawing-selection').getByText('2개').waitFor()
  await p.keyboard.press('Control+c')
  await p.keyboard.press('Control+v')
  await p.keyboard.press('Control+z')
  await button(p, '다시 실행').click()
  await button(p, '도형 레이어').click()
  assert.equal(await p.locator('.layer-row').count(), 4)
  await button(p, '평행 채널 1 잠금').click()
  await p.keyboard.press('Escape')
  await button(p, '현재 차트 도형 모두 삭제').click()
  await button(p, '주').click()
  await p.reload()
  await button(p, '도형 레이어').click()
  assert.equal(await p.locator('.layer-row').count(), 1)
  await button(p, '평행 채널 1 잠금 해제').click()
})

test('선택 구간의 CSV·조건 백테스트와 체결 마커 및 리서치 노트 복원', async (t) => {
  const p = await openPage(t)
  const plot = p.locator('canvas[tabindex]')
  await button(p, '구간 분석').click()
  await drag(p, plot, [25, 270], [766, 220])
  const dialog = p.locator('dialog')
  await dialog.getByText('최대 낙폭 (MDD)').waitFor()
  const pending = p.waitForEvent('download')
  await button(p, 'CSV 저장').click()
  const { readFile } = await import('node:fs/promises')
  const csv = await readFile(await (await pending).path(), 'utf8')
  const plotWidth = (await plot.boundingBox()).width - 78
  const step = (plotWidth - Math.min(40, plotWidth * 0.035)) / 120
  assert.equal(csv.split('\r\n').length, Math.floor(766 / step) - Math.floor(25 / step) + 2)
  await button(dialog, '백테스트').click()
  await dialog.getByLabel('매수 조건').fill('1')
  await dialog.getByLabel('매도 조건').fill('0')
  await button(p, '체결 1건 차트에 표시').click()
  assert.equal(await button(p, '구간 분석').getAttribute('aria-pressed'), 'true')
  await button(p, '커서 · 이동').click()
  assert.ok(await p.locator('.event-mark[title*="백테스트 매수"]').count())
  await plot.click({ button: 'right', position: { x: 220, y: 130 } })
  await button(p, '리서치 노트 추가').click()
  await p.getByLabel('노트 내용').fill('추후 다시 확인')
  await button(p, '노트 저장').click()
  await p.reload()
  await p.locator('.event-mark[title*="노트"]').first().click()
  if ((await p.locator('.event-list details').count()) > 1)
    await p.locator('.event-list summary').filter({ hasText: '노트' }).click()
  await p.getByText('추후 다시 확인').waitFor()
  await button(p, '노트 삭제').click()
  assert.equal(await p.locator('.event-mark[title*="노트"]').count(), 0)
})

test('로컬 워커로 유사 패턴을 찾아 결과를 새 차트에서 연다', async (t) => {
  const p = await openPage(t)
  await button(p, '구간 분석').click()
  await drag(p, p.locator('canvas[tabindex]'), [460, 250], [628, 189])
  const dialog = p.locator('dialog')
  await button(dialog, '유사 패턴').click()
  await dialog.getByLabel('패턴 검색 범위').selectOption('all')
  await dialog.locator('.pattern-row').first().waitFor()
  assert.equal(await dialog.locator('.pattern-row').count(), 30)
  await dialog.locator('.pattern-row').first().click()
  assert.equal(await chart(p).locator('.tab-main').count(), 2)
  await p.reload()
  await p.locator('canvas[tabindex]').waitFor()
  const current = await readState(p)
  assert.ok(current.panels[current.current].offset > 30)
  assert.ok(current.panels[current.current].count <= 30)
})

test('비교 종목과 기준일, 보조지표 중복·병합·최대화·높이·템플릿 보존', async (t) => {
  const p = await openPage(t)
  await button(p, '종목 비교').click()
  const dialog = p.locator('dialog')
  await button(dialog, 'KOSPI').click()
  await button(dialog, 'SK하이닉스').click()
  const snapshot = () =>
    dialog.locator('.analysis-grid dd, .compare-table tbody tr').allTextContents()
  const beforeSearch = await snapshot()
  assert.equal(beforeSearch.length, 5)
  const searchBox = dialog.getByLabel('비교 종목 검색')
  await searchBox.fill('NAVER')
  await button(dialog, 'NAVER').waitFor()
  assert.deepEqual(await snapshot(), beforeSearch)
  await searchBox.clear()
  assert.deepEqual(await snapshot(), beforeSearch)
  await dialog.getByLabel('기준일').fill('2026-11-30')
  assert.notDeepEqual(await snapshot(), beforeSearch)
  assert.equal(await dialog.getByText('표본 부족 · 0쌍').count(), 2)
  await dialog.getByLabel('기준일').fill('2026-10-01')
  assert.equal(await dialog.getByText(/표본 부족/).count(), 0)
  assert.equal(await dialog.locator('tbody tr').count(), 2)
  await button(dialog, '차트 보기').click()
  await p
    .locator('.compare-legend')
    .getByText(/SK하이닉스/)
    .waitFor()
  const divider = p.locator('.study-resize').last()
  const top = (await divider.boundingBox()).y
  await drag(p, divider, [70, 3], [70, -15])
  assert.ok((await divider.boundingBox()).y < top - 12)
  await button(p, 'RSI 창 최대화').click()
  assert.equal(await p.locator('.band-label').count(), 1)
  await button(p, 'RSI 창 복원').click()
  await button(p, '보조지표').click()
  await p.getByLabel('지표 검색').fill('rsi')
  await button(p, '상대강도지수 추가').click()
  await p.locator('.study-popup').getByText('사용 중 4').click()
  const choices = p.getByLabel('RSI 14 표시 창')
  await choices.last().selectOption('rsi')
  assert.equal(await p.locator('.band-label').count(), 2)
  await button(p, '템플릿').click()
  await p.getByPlaceholder('지표 템플릿 이름').fill('보조지표 시험')
  await button(p, '저장').click()
  await button(p, '과매도 탐색').click()
  await button(p, '템플릿').click()
  await button(p, '보조지표 시험').click()
  await p.keyboard.press('Escape')
  await p.reload()
  await p.locator('.compare-legend').waitFor()
  assert.equal(await p.locator('.band-label').count(), 2)
  const chartState = (await readState(p)).panels['tab-chart']
  assert.equal(chartState.studies.length, 4)
  assert.equal(chartState.compare.anchor, Date.UTC(2026, 9, 1))
  assert.ok(chartState.studies.find((s) => s.key === 'vol').height < 0.2)
})

test('사용자 수식과 조건 강조를 저장하고 잘못된 수식은 적용할 수 없다', async (t) => {
  const p = await openPage(t)
  await button(p, '보조지표').click()
  await button(p, '사용자 정의 추가').click()
  await p.getByLabel('표시 이름').fill('고저 차이')
  assert.equal(
    await p.getByLabel('표시 이름').evaluate((el) => getComputedStyle(el).outlineOffset),
    '0px',
  )
  await p.getByLabel('지표 수식').fill('window()')
  assert.ok(await button(p, '적용').isDisabled())
  await p.getByLabel('지표 수식').fill('H - L')
  await button(p, '적용').click()
  await p.keyboard.press('Escape')
  await button(p, '차트 메뉴').click()
  await button(p, '조건 강조').click()
  await button(p, '직접 만들기').click()
  await p.getByLabel('조건 이름').fill('거래 발생')
  await p.getByLabel('강조 수식').fill('V > 0')
  await button(p, '목록에 반영').click()
  await button(p, '적용').click()
  await p.reload()
  await p
    .locator('.overlay-labels')
    .getByText(/거래 발생/)
    .waitFor()
  await p.locator('.band-label').getByText('고저 차이').waitFor()
})

test('창 연결로 차트와 회사정보의 종목, 두 차트의 십자선과 봉 주기를 맞춘다', async (t) => {
  const p = await openPage(t)
  await button(chart(p), '창 메뉴').click()
  await button(p, '탭 복제').click()
  await splitActiveChart(p, 'bottom')
  const charts = p.locator('[data-kind=chart]')
  async function join(area) {
    await button(area, '창 연결').click()
    await button(p, '파랑 그룹').click()
    await p.keyboard.press('Escape')
  }
  await join(charts.first())
  await join(company(p))
  await join(charts.last())
  await typeStock(search(company(p), '회사정보'), '000660')
  for (const area of await charts.all())
    assert.equal(await search(area, '차트').inputValue(), 'SK하이닉스')
  await charts
    .first()
    .locator('canvas[tabindex]')
    .hover({ position: { x: 336, y: 75 } })
  const plot = (area) => area.locator('.price-plot[data-cursor-time]')
  await plot(charts.last()).waitFor()
  assert.equal(
    await plot(charts.first()).getAttribute('data-cursor-time'),
    await plot(charts.last()).getAttribute('data-cursor-time'),
  )
  await button(charts.first(), '창 연결').click()
  await p.getByRole('checkbox', { name: '봉 주기' }).click()
  await p.keyboard.press('Escape')
  await button(charts.first(), '주').click()
  assert.equal(await button(charts.last(), '주').getAttribute('aria-pressed'), 'true')
  await p.reload()
  await button(company(p), '창 연결').click()
  await button(p, '연결 해제').click()
  await p.keyboard.press('Escape')
  await typeStock(search(company(p), '회사정보'), '현대차')
  assert.equal(await firstChart(p).inputValue(), 'SK하이닉스')
})

test('4분할에서 확대해도 포인터를 옮길 때까지 같은 날짜의 십자선이 유지된다', async (t) => {
  const p = await openPage(t)
  await button(p, '레이아웃').click()
  await button(p, '작업공간 저장 · 불러오기').click()
  await button(p, '4분할 · 5분 · 1시간 · 일 · 주').click()
  for (const area of await p.locator('[data-kind=chart]').all()) {
    await button(area, '일').click()
  }
  const canvas = p.locator('canvas[tabindex]')
  const times = () =>
    p.locator('.price-plot').evaluateAll((nodes) => nodes.map((n) => n.dataset.cursorTime))
  const linked = p.locator('.price-plot[data-cursor-time]')
  await canvas.first().hover({ position: { x: 290, y: 130 } })
  await linked.nth(3).waitFor()
  await p.mouse.wheel(0, -150)
  await p.waitForFunction(
    (key) => JSON.parse(localStorage.getItem(key))?.panels['tab-five']?.count < 120,
    storageKey,
  )
  const values = await times()
  assert.ok(values[0])
  assert.deepEqual(values, Array(4).fill(values[0]))
  await canvas.last().hover({ position: { x: 180, y: 110 } })
  await p.waitForFunction(
    (time) => document.querySelector('.price-plot').dataset.cursorTime !== time,
    values[0],
  )
  await linked.nth(3).waitFor()
  assert.equal(new Set(await times()).size, 1)
  await p.mouse.move(50, 25)
  await linked.first().waitFor({ state: 'detached' })
})

test('기본 프리셋과 직접 저장한 작업공간 및 이전 상태를 복원한다', async (t) => {
  const p = await openPage(t)
  const open = async () => {
    await button(p, '레이아웃').click()
    await button(p, '작업공간 저장 · 불러오기').click()
  }
  await typeStock(firstChart(p), 'NAVER')
  await open()
  await p.getByPlaceholder('작업공간 이름').fill('나의 작업')
  await button(p, '저장').click()
  await button(p, '4분할 · 5분 · 1시간 · 일 · 주').click()
  assert.equal(await p.locator('[data-kind=chart]').count(), 4)
  for (const c of await p.locator('[data-kind=chart]').all())
    assert.equal(await search(c, '차트').inputValue(), 'NAVER')
  await open()
  await button(p, '반도체 비교 · 삼성전자와 SK하이닉스').click()
  assert.equal(await p.locator('.compare-legend').count(), 2)
  await p.reload()
  await open()
  await button(p, '직전 작업공간 복원').click()
  assert.equal(await p.locator('[data-kind=chart]').count(), 4)
  await open()
  await button(p, '재무 분석 · 실적과 밸류에이션').click()
  await p.locator('.band-label').filter({ hasText: '매출액' }).waitFor()
  await open()
  await button(p, '나의 작업').click()
  assert.equal(await p.locator('[data-kind=chart]').count(), 1)
  assert.equal(await firstChart(p).inputValue(), 'NAVER')
})

test('상단에서 연 백테스트의 전체 이력 선택과 입력 조건은 탭을 오가도 유지된다', async (t) => {
  const p = await openPage(t)
  await button(p, '현재 구간 백테스트').click()
  const dialog = p.locator('dialog')
  await button(dialog, '기간 변경').click()
  await button(dialog, '전체 이력').click()
  await button(dialog, '기간 적용').click()
  await dialog.getByText(/일봉 2600개 · 2,600거래일/).waitFor()
  await dialog.getByLabel('매수 조건').fill('RSI(9) < 25')
  await button(dialog, '통계').click()
  await button(dialog, '백테스트').click()
  assert.equal(await dialog.getByLabel('매수 조건').inputValue(), 'RSI(9) < 25')
})

test('하이킨 아시 합성값과 변환 전 종가를 좁은 차트와 PNG에서도 식별한다', async (t) => {
  const p = await openPage(t)
  const price = p.locator('.legend-price > b')
  const original = await price.textContent()
  await button(p, '차트 유형').click()
  await button(p, '하이킨 아시').click()
  const badge = button(p, '하이킨 아시 합성 종가와 변환 전 시세')
  await badge.waitFor()
  const synthetic = await price.textContent()
  assert.notEqual(original, synthetic)
  assert.match(await p.locator('.ha-original').textContent(), new RegExp(original))
  for (const width of [800, 390]) {
    await p.setViewportSize({ width, height: 720 })
    await badge.click()
    const details = await p.locator('.ha-detail').textContent()
    assert.ok(details.includes('변환 전 종가 ' + original))
    assert.ok(details.includes('합성 종가 ' + synthetic))
    await p.keyboard.press('Escape')
  }
  const png = await chartPng(p)
  assert.match(png.name, /하이킨 아시 · 예시 수정주가/)
  const labels = png.labels.join(' ')
  assert.ok(labels.includes('합성 종가 ' + synthetic) && labels.includes('변환 전 ' + original))
  await p.setViewportSize({ width: 1440, height: 900 })
  await button(p, '차트 유형').click()
  await button(p, '캔들').click()
  await badge.waitFor({ state: 'detached' })
  assert.equal(await price.textContent(), original)
})

test('월봉·분봉의 하단, 비교와 저장 파일은 마지막으로 포함한 시각을 쓴다', async (t) => {
  const p = await openPage(t)
  await button(p, '월').click()
  assert.match(await p.locator('.chart-range').textContent(), / – 2026\.11\.30$/)
  await button(p, '종목 비교').click()
  await p.getByText('2026.11.30 종가까지').waitFor()
  await button(p, '차트 보기').click()
  const png = await chartPng(p)
  assert.match(png.name, /2026\.11\.30.*\.png$/)
  assert.ok(png.labels.some((text) => text.includes('월봉 · 2026.11.30')))
  await button(p, '5분').click()
  assert.match(await p.locator('.chart-range').textContent(), /15:29$/)
  await button(p, '현재 구간 백테스트').click()
  const csv = p.waitForEvent('download')
  await button(p, 'CSV 저장').click()
  assert.match((await csv).suggestedFilename(), /2026\.11\.30 15-29\.csv$/)
})

test('주봉 고가를 기록한 일봉의 날짜로 이동하고 확장 CSV에서 출처와 기간을 확인한다', async (t) => {
  const { samsung } = await import('../src/market/catalog.ts')
  const { getBars } = await import('../src/market/mock.ts')
  const { day } = await import('../src/market/format.ts')
  const p = await openPage(t)
  await button(p, '주').click()
  await button(p, '현재 구간 백테스트').click()
  const dialog = p.locator('dialog')
  await button(dialog, '통계').click()
  await dialog.getByText('누적 거래량 · 예시').waitFor()
  await dialog.getByLabel('확장 CSV').check()
  const pending = p.waitForEvent('download')
  await button(dialog, 'CSV 저장').click()
  const file = await pending
  assert.match(file.suggestedFilename(), /주봉_예시 수정주가/)
  const { readFile } = await import('node:fs/promises')
  const csv = await readFile(await file.path(), 'utf8')
  assert.match(csv.split('\r\n').at(-1), /,주봉,예시,Y,2026\.11\.30,,,$/)
  const first = csv.split('\r\n')[1].slice(0, 10)
  const peak = getBars(samsung)
    .filter((b) => day(b.time) >= first)
    .reduce((a, b) => (a.high >= b.high ? a : b))
  await button(dialog, '구간 고가 ' + day(peak.time) + ' 차트로 이동').click()
  await p
    .locator('.target-caption')
    .getByText('구간 고가 ' + day(peak.time), { exact: true })
    .waitFor()
  await p.locator('.chart-target').waitFor()
  await button(p, '날짜 강조 해제').click()
  assert.equal(await p.locator('.chart-target').count(), 0)
})

test('주봉 구간 분석은 마지막 주의 거래일을 모두 포함해 통계와 노트에 표시한다', async (t) => {
  const p = await openPage(t)
  await button(p, '주').click()
  await button(p, '현재 구간 백테스트').click()
  const dialog = p.locator('dialog')
  await button(dialog, '기간 변경').click()
  await dialog.getByLabel('구간 시작').fill('2026-11-23')
  await dialog.getByLabel('구간 종료').fill('2026-11-23')
  await button(dialog, '기간 적용').click()
  await button(dialog, '통계').click()
  await dialog.getByText(/주봉 1개 · 5거래일/).waitFor()
  await dialog.getByText('2026.11.23 – 2026.11.27').waitFor()
  await button(dialog, '리서치 노트').click()
  await dialog.getByText(/2026\.11\.23.*2026\.11\.27/).waitFor()
})

test('모든 지표를 연 좁은 창에서는 차트만 스크롤하고 가격 창만 따로 최대화할 수 있다', async (t) => {
  const { definitions, defaultStudy } = await import('../src/chart/model.ts')
  const p = await openPage(t)
  await p.waitForFunction((key) => localStorage.getItem(key) !== null, storageKey)
  const stored = await readState(p)
  stored.panels['tab-chart'].studies = definitions.map(defaultStudy)
  await p.addInitScript(
    ([key, value]) => localStorage.setItem(key, value),
    [storageKey, JSON.stringify(stored)],
  )
  await p.setViewportSize({ width: 1280, height: 800 })
  await p.reload()
  const plot = p.locator('.price-plot')
  await plot.waitFor()
  assert.equal(await p.locator('.study-label').count(), definitions.length)
  const positions = await p
    .locator('.band-label')
    .evaluateAll((rows) => rows.map((n) => n.getBoundingClientRect().y))
  assert.ok(positions.slice(1).every((top, i) => top - positions[i] >= 42))
  assert.ok((await p.locator('.chart-footer').boundingBox()).y < 780)
  await button(p, '가격 창 최대화').click()
  assert.equal(await p.locator('.band-label').count(), 0)
  await button(p, '가격 창 복원').click()
  await button(p, '5분').click()
  assert.equal(await p.locator('.study-label').count(), definitions.length)
})

test('회사 지표의 공통 날짜 고정, 비교, 표 및 지표 편집', async (t) => {
  const p = await openPage(t)
  const panel = company(p)
  await panel.getByRole('tab', { name: '지표 추이' }).click()
  const area = panel.locator('.indicators')
  assert.equal(await area.locator('.ind-metric').count(), 12)
  const date = area.locator('.ind-date b')
  const end = await date.textContent()
  const plot = area.locator('.ind-plot').first()
  await plot.press('ArrowLeft')
  assert.notEqual(await date.textContent(), end)
  assert.equal(await plot.getAttribute('aria-valuetext'), await date.textContent())
  await plot.press('End')
  assert.equal(await date.textContent(), end)
  await button(area, '고정 해제').click()
  const canvas = chart(p).locator('canvas[tabindex]')
  await canvas.hover({ position: { x: 160, y: 90 } })
  const stamp = await chart(p)
    .locator('.price-plot[data-cursor-time]')
    .getAttribute('data-cursor-time')
  const expected = new Date(Number(stamp)).toISOString().slice(0, 10).replaceAll('-', '.')
  await area.locator('.ind-date b').getByText(expected, { exact: true }).waitFor()
  await button(area, '이전 거래일').click()
  assert.notEqual(await date.textContent(), end)
  await button(area, '고정 해제').click()
  assert.equal(await date.textContent(), end)
  await button(area, '비교').click()
  await area.locator('.ind-combined').waitFor()
  await button(area, '지표 설정').click()
  await area.getByLabel('비교 기준').selectOption('전년 대비')
  await button(area, '표').click()
  assert.equal(await area.locator('tbody tr').count(), 12)
  await button(area, '지표 편집').click()
  await area.getByLabel('지표 추가').selectOption('volume')
  await button(area, '거래량 위로').click()
  assert.equal(await area.locator('tbody tr').count(), 13)
  await panel.getByRole('tab', { name: '개요' }).click()
  await panel.getByRole('tab', { name: '지표 추이' }).click()
  assert.equal(await area.locator('tbody tr').count(), 13)
  await button(area, '추이').click()
  assert.equal(await area.locator('.ind-metric').count(), 13)
})

test('전략 실험실에서 재무·수급, 저장 전략, 다종목과 구간 외 검증을 실행한다', async (t) => {
  const p = await openPage(t)
  await button(p, '현재 구간 백테스트').click()
  const d = p.locator('dialog')
  await button(d, '전략 실험실').click()
  const lab = d.locator('.lab')
  const result = lab.locator('.lab-results')
  const run = async (task) => {
    await button(lab, task + ' 실행').click()
    await lab.locator('.lab-results, [role=alert]').first().waitFor()
    assert.deepEqual(await lab.locator('[role=alert]').allTextContents(), [])
    await result.waitFor()
  }
  await button(lab, '재무 예시').click()
  await run('단일 종목')
  await button(lab, '수급·주봉 예시').click()
  await run('단일 종목')
  await lab.getByText(/전략 저장과 불러오기/).click()
  await lab.getByLabel('전략 이름').fill('수급 전략')
  await button(lab, '전략 저장').click()
  await d.getByLabel('매수 조건').fill('1')
  await d.getByLabel('매도 조건').fill('0')
  await button(lab, '전략 비교').click()
  await run('전략 비교')
  assert.equal(await result.locator('tbody tr').count(), 2)
  await button(lab, '일괄 검사').click()
  await run('일괄 검사')
  assert.equal(await result.locator('tbody tr').count(), 16)
  await button(lab, '포트폴리오').click()
  await lab.getByLabel('추가 종목').fill('NAVER')
  await lab.getByRole('button', { name: /＋ NAVER/ }).click()
  await run('포트폴리오')
  await result.getByText('공동 자금 · 2종목').waitFor()
  await button(lab, '최적화').click()
  await button(lab, 'PARAM 예시 적용').click()
  await run('최적화')
  await result.getByText(/구간 외 검증/).waitFor()
})

test('비교 범례와 표의 이름은 본문색을 쓰고 두 테마에서 같은 색 표식으로 선을 구분한다', async (t) => {
  const p = await openPage(t)
  const dialog = p.locator('dialog')
  await button(p, '종목 비교').click()
  await button(dialog, 'KOSPI').click()
  await button(dialog, 'SK하이닉스').click()
  await dialog.getByLabel('비교 종목 검색').fill('NAVER')
  await button(dialog, 'NAVER').click()
  const colors = async (parent) =>
    parent
      .locator('.series-label i')
      .evaluateAll((els) => els.map((el) => getComputedStyle(el).backgroundColor))
  const expected = await colors(dialog)
  assert.equal(new Set(expected).size, 3)
  await button(dialog, '차트 보기').click()
  const legend = p.locator('.compare-legend')
  await legend.waitFor()
  for (const theme of ['dark', 'light']) {
    if (theme === 'light') await button(p, '라이트 모드').click()
    assert.deepEqual(await colors(legend), expected)
    const contrast = await legend.evaluate((legend) => {
      const background = getComputedStyle(legend).backgroundColor
      const luminance = (color) =>
        color
          .match(/\d+/g)
          .map(Number)
          .reduce((total, n, i) => {
            const value = n / 255
            return (
              total +
              [0.2126, 0.7152, 0.0722][i] *
                (value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4)
            )
          }, 0)
      const bg = luminance(background)
      return Array.from(legend.querySelectorAll('.series-label'), (label) => {
        const fg = luminance(getComputedStyle(label).color)
        return (Math.max(bg, fg) + 0.05) / (Math.min(bg, fg) + 0.05)
      })
    })
    assert.equal(contrast.length, 3)
    assert.ok(contrast.every((value) => value >= 4.5))
    await button(p, '종목 비교').click()
    assert.deepEqual(await colors(dialog), expected)
    assert.equal(
      await dialog
        .locator('.compare-table .series-label')
        .first()
        .evaluate((el) => getComputedStyle(el).color),
      await legend
        .locator('.series-label')
        .first()
        .evaluate((el) => getComputedStyle(el).color),
    )
    await button(dialog, '차트 보기').click()
  }
})

test('같은 종목 차트의 주기·시세 기준과 대화 탭 이름이 좁은 화면의 목록과 키보드에서도 일치한다', async (t) => {
  const p = await openPage(t)
  const { initialWorkspace } = await import('../src/workspace/state.ts')
  const { serialize } = await import('../src/workspace/storage.ts')
  const state = JSON.parse(serialize(initialWorkspace()))
  const source = state.panels['tab-chart']
  state.panels['tab-month'] = { ...source, interval: '월' }
  state.panels['tab-raw'] = { ...source, display: { ...source.display, adjusted: false } }
  state.panels['tab-chat-2'] = { ...state.panels['tab-chat'], draft: '개인 초안' }
  state.panels['tab-chat-3'] = { ...state.panels['tab-chat'], stock: '000660' }
  state.layout = {
    kind: 'group',
    active: 'tab-chart',
    tabs: [
      'tab-chart',
      'tab-raw',
      'tab-month',
      'tab-company',
      'tab-chat',
      'tab-chat-2',
      'tab-chat-3',
    ],
  }
  await p.addInitScript(
    ([key, state]) => localStorage.setItem(key, JSON.stringify(state)),
    [storageKey, state],
  )
  await p.reload()
  const expected = [
    '삼성전자 · 일봉 · 예시 수정주가',
    '삼성전자 · 일봉 · 예시 원주가',
    '삼성전자 · 월봉',
    '삼성전자 · 회사정보',
    '삼성전자 · AI 채팅 1',
    '삼성전자 · AI 채팅 2',
    'SK하이닉스 · AI 채팅',
  ]
  const tabs = p.getByRole('tablist', { name: '열린 탭', exact: true })
  const focused = tabs.getByRole('tab', { name: expected[0], exact: true })
  await focused.focus()
  for (const width of [1440, 320, 900, 320]) {
    await p.setViewportSize({ width, height: 780 })
    await tabs
      .locator('.tab[draggable="' + (width > 760) + '"]')
      .first()
      .waitFor()
    assert.ok(await focused.evaluate((el) => el === document.activeElement))
    assert.deepEqual(
      await tabs.getByRole('tab').evaluateAll((all) => all.map((tab) => tab.title)),
      expected,
    )
    assert.deepEqual(await tabs.getByRole('tab').allTextContents(), expected)
    assert.deepEqual(
      await tabs.locator('.tab-close').evaluateAll((all) => all.map((tab) => tab.title)),
      expected.map((name) => name + ' 닫기'),
    )
  }
  for (const title of expected.slice(1)) {
    await p.keyboard.press('ArrowRight')
    const current = tabs.getByRole('tab', { name: title, exact: true, selected: true })
    assert.ok(await current.evaluate((el) => el === document.activeElement))
    assert.equal(await p.locator('.pane').getAttribute('aria-label'), title)
  }
  await button(p, '열린 탭 목록').click()
  const list = p.locator('.tab-list-popup')
  assert.deepEqual(
    await list
      .getByRole('button')
      .evaluateAll((all) => all.map((button) => button.getAttribute('aria-label'))),
    expected,
  )
  assert.ok(
    await list.evaluate(
      (el) => el.scrollWidth <= el.clientWidth && el.getBoundingClientRect().right <= innerWidth,
    ),
  )
  await button(list, expected[5]).click()
  assert.equal(await p.getByLabel('AI 메시지').inputValue(), '개인 초안')
  await button(p, '열린 탭 목록').click()
  await button(list, expected[2]).click()
  await p.locator('.chart-panel').waitFor()
  await button(p, expected[1] + ' 닫기').click()
  await tabs.getByRole('tab', { name: '삼성전자 · 일봉', exact: true }).waitFor()
})

test('차트 아래 날짜와 작은 화면의 메뉴에서 현재 보이는 봉의 통계를 연다', async (t) => {
  const p = await openPage(t)
  const footer = chart(p).locator('.chart-footer')
  await button(footer, '30봉').click()
  const dates = await footer.locator('.chart-range').textContent()
  await button(footer, '화면 구간 분석').click()
  const dialog = p.getByRole('dialog')
  await dialog.getByText(dates, { exact: true }).waitFor()
  await dialog.getByText(/일봉 30개/).waitFor()
  await dialog.getByText('최대 낙폭 (MDD)').waitFor()
  await p.keyboard.press('Escape')
  await p.setViewportSize({ width: 360, height: 810 })
  assert.ok(await footer.evaluate((el) => el.clientWidth >= el.scrollWidth))
  await button(footer, '화면 구간 분석').click()
  await dialog.getByText(dates, { exact: true }).waitFor()
  await p.keyboard.press('Escape')
  await button(chart(p), '차트 메뉴').click()
  await p.getByText('보이는 구간 분석', { exact: true }).click()
  await dialog.getByText(dates, { exact: true }).waitFor()
  assert.ok(await dialog.evaluate((el) => el.clientWidth >= el.scrollWidth))
})
