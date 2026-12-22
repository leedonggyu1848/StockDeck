import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { chromium } from 'playwright-core'
import { createServer } from 'vite'

let server, browser
before(async () => {
  server = await createServer({
    server: { host: '127.0.0.1', port: 0, open: false, hmr: false },
    cacheDir: 'node_modules/.vite-design-test',
  })
  await server.listen()
  browser = await chromium.launch(
    process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' },
  )
})
after(async () => {
  await browser?.close()
  await server?.close()
})

const button = (area, name) => area.getByRole('button', { name, exact: true })
const input = (area, name) => area.getByLabel(name, { exact: true })
const css = (el, key) =>
  el.evaluate((node, k) => getComputedStyle(node).getPropertyValue(k).trim(), key)

async function open(t, path = 'design', width = 1440) {
  const page = await browser.newPage({ viewport: { width, height: 900 } })
  const url = server.resolvedUrls.local[0]
  const errors = []
  t.after(async () => {
    await page.close()
    assert.deepEqual(errors, [])
  })
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text())
  })
  page.on('request', (request) => {
    if (!request.url().startsWith(url) || request.url().startsWith(url + 'api/')) {
      errors.push(request.url())
    }
  })
  await page.goto(url + path)
  await page.locator('.ds-market canvas').waitFor()
  page.setDefaultTimeout(5000)
  return page
}

test('디자인 편집은 테마별 색상과 공통 크기를 실제 UI 및 캔버스에 적용하고 CSS로 내보낸다', async (t) => {
  const p = await open(t)
  const root = p.locator('html')
  const save = button(p, '저장')
  const inspector = p.getByRole('complementary')
  const dark = await css(root, '--solid')
  assert.equal(await root.getAttribute('data-density'), 'normal')
  assert.equal(await root.getAttribute('data-theme'), 'dark')
  assert.equal(await p.locator('.app').count(), 0)
  await input(inspector, '기본 버튼').fill('#123456')
  await input(inspector, '상승').fill('#13be67')
  await input(inspector, '기본 글자').fill('15')
  await input(inspector, '버튼 모서리').fill('10')
  assert.equal(await css(save, 'background-color'), 'rgb(18, 52, 86)')
  assert.equal(await css(save, 'border-radius'), '10px')
  assert.equal(await css(save, 'font-size'), '15px')
  assert.equal(await css(p.locator('.ds-quote .up'), 'color'), 'rgb(19, 190, 103)')
  await p.waitForFunction(() => {
    const canvas = document.querySelector('canvas')
    const { data } = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height)
    for (let i = 0; i < data.length; i += 4)
      if (data[i] === 19 && data[i + 1] === 190 && data[i + 2] === 103) return true
    return false
  })
  await button(p, '라이트 모드').click()
  assert.notEqual(await css(root, '--solid'), '#123456')
  assert.equal(await css(save, 'font-size'), '15px')
  assert.equal(await input(inspector, '패널 배경').inputValue(), '#ffffff')
  await input(p, '--solid').fill('#625400')
  await button(p, '다크 모드').click()
  assert.equal(await css(root, '--solid'), '#123456')
  await button(p, '좁게').click()
  assert.equal(await css(root, '--control-height'), '24px')
  await button(p, '넓게').click()
  assert.equal(await css(root, '--control-height'), '32px')
  const pending = p.waitForEvent('download')
  await button(p, 'CSS 내보내기').click()
  const file = await pending
  assert.equal(file.suggestedFilename(), 'stockdeck-tokens.css')
  const tokens = await readFile(await file.path(), 'utf8')
  const rules = await p.evaluate((text) => {
    const sheet = new CSSStyleSheet()
    sheet.replaceSync(text)
    return [...sheet.cssRules].map((rule) => {
      const read = (key) => rule.style.getPropertyValue(key).trim()
      return [rule.selectorText, read('--solid'), read('--control-height'), read('--font-sm')]
    })
  }, tokens)
  assert.deepEqual(rules[0].slice(0, 3), [':root', '#123456', '32px'])
  assert.match(rules[0][3], /var\(--font-md\)/)
  assert.deepEqual(rules[1].slice(0, 2), [':root[data-theme="light"]', '#625400'])
  await button(inspector, '초기화').click()
  assert.equal(await css(root, '--solid'), dark)
  assert.equal(await root.getAttribute('data-density'), 'normal')
  assert.deepEqual(await p.evaluate(() => Object.keys(localStorage)), [])
})

test('색상 코드 입력은 유효한 값만 반영하고 반투명 견본의 알파를 보존한다', async (t) => {
  const p = await open(t)
  const root = p.locator('html')
  const field = input(p, '기본 버튼 색상 코드')
  const original = await field.inputValue()
  await field.fill('#12zz56')
  assert.equal(await field.getAttribute('aria-invalid'), 'true')
  await field.press('Tab')
  assert.equal(await field.inputValue(), original)
  await field.fill('01f')
  await field.press('Enter')
  assert.equal(await css(root, '--solid'), '#0011ff')
  assert.equal(await input(p, '--solid').inputValue(), '#0011ff')
  await field.fill('#567abc')
  await field.press('Escape')
  await field.press('Tab')
  assert.equal(await css(root, '--solid'), '#0011ff')
  const backdrop = input(p, '--backdrop 색상 코드')
  await backdrop.fill('#3457')
  await backdrop.press('Enter')
  assert.equal(await css(root, '--backdrop'), '#33445577')
  await input(p, '--backdrop').fill('#123456')
  await button(p, '라이트 모드').click()
  assert.equal(await css(root, '--backdrop'), '#12345677')
})

test('시세 예시, 검색, 키보드 탭, 팝업과 대화상자가 독립적으로 동작한다', async (t) => {
  const p = await open(t)
  await button(p, '현대차').click()
  const search = p.getByRole('combobox', { name: '예시 종목 검색' })
  assert.equal(await search.inputValue(), '현대차')
  await search.click()
  await search.fill('네이버')
  await search.press('Enter')
  await button(p, '주').click()
  await button(p, '차트 유형').click()
  await button(p, '영역').click()
  await p.getByRole('img', { name: 'NAVER 주봉 영역 차트' }).waitFor()
  const favorite = button(p, '관심 종목')
  await favorite.focus()
  await p.getByRole('tooltip').waitFor()
  await p.keyboard.press('Escape')
  await p.getByRole('tooltip').waitFor({ state: 'hidden' })
  await p.getByRole('tab', { name: '종가' }).press('ArrowRight')
  assert.equal(await p.locator('[role="tab"]:focus').innerText(), '거래량')
  await button(p, '60일').click()
  await p.getByRole('img', { name: '60일 거래량' }).waitFor()
  await button(p, '목록 메뉴').click()
  await p.keyboard.press('Escape')
  assert.equal(await p.locator('button:focus').getAttribute('aria-label'), '목록 메뉴')
  await button(p, '대화상자 열기').click()
  const dialog = p.getByRole('dialog')
  await input(dialog, '목록 이름').fill('검증용 목록')
  await input(dialog, '목록 이름').press('Enter')
  await p.getByText('검증용 목록', { exact: true }).waitFor()
  await dialog.waitFor({ state: 'hidden' })
  await button(p, '헤더 고정').click()
  assert.equal(await css(p.locator('#tables th').first(), 'position'), 'sticky')
})

test('입력 요소는 레이블로 찾고 키보드로 조작할 수 있다', async (t) => {
  const p = await open(t, 'design#fields')
  const fields = p.locator('#fields')
  const memo = fields.getByRole('textbox', { name: '지표 메모' })
  const memoToggle = fields.getByRole('checkbox', { name: '메모 사용' })
  await memo.fill('설정 변경')
  await memoToggle.press('Space')
  assert.ok(await memo.isDisabled())
  await memoToggle.press('Space')
  assert.equal(await memo.inputValue(), '설정 변경')
  const line = fields.getByRole('combobox', { name: '선 모양' })
  await line.selectOption('점선')
  assert.equal(await line.inputValue(), '점선')
  const slider = fields.getByRole('slider', { name: '불투명도' })
  await slider.press('Home')
  await slider.press('ArrowRight')
  assert.equal(await slider.inputValue(), '1')
  assert.equal(await slider.getAttribute('aria-valuetext'), '1%')
})

test('코드 복사는 현재 예제 소스와 일치하고 아이콘도 검색해 복사할 수 있다', async (t) => {
  const p = await open(t, 'design/#buttons')
  await p.context().grantPermissions(['clipboard-read', 'clipboard-write'])
  await button(p, '버튼 코드 보기').click()
  await button(p, '코드 복사').click()
  await p.locator('#buttons-code').getByText('복사했습니다').waitFor()
  const source = await readFile('src/ui/showcase/examples/Buttons.tsx', 'utf8')
  assert.equal(await p.evaluate(() => navigator.clipboard.readText()), source)
  await button(p, '버튼 코드 닫기').click()
  await button(p, '시세 미리보기 코드 보기').click()
  await button(p, 'market.css').click()
  await button(p, '코드 복사').click()
  await p.locator('#market-code').getByText('복사했습니다').waitFor()
  const styles = await readFile('src/ui/showcase/examples/market.css', 'utf8')
  assert.equal(await p.evaluate(() => navigator.clipboard.readText()), styles)
  await button(p, '시세 미리보기 코드 닫기').click()
  await input(p, '아이콘 이름 검색').fill('sliders')
  await button(p, 'sliders').click()
  await p.locator('#icons').getByText('복사했습니다').waitFor()
  assert.equal(await p.evaluate(() => navigator.clipboard.readText()), '<Icon name="sliders" />')
})

test('작은 화면의 편집기와 봉 주기 선택기는 작업공간에 영향을 주지 않는다', async (t) => {
  const p = await open(t, 'design/', 360)
  await p.getByRole('combobox', { name: '봉 주기' }).selectOption('월')
  await p.getByRole('img', { name: '삼성전자 월봉 캔들 차트' }).waitFor()
  await button(p, '스타일 편집').click()
  await input(p, '기본 글자').fill('16')
  await input(p, '간격 배율').fill('1.25')
  for (const width of [320, 390, 768, 1024, 1280]) {
    await p.setViewportSize({ width, height: 760 })
    const overflow = await p.evaluate(() =>
      [
        ...document.querySelectorAll(
          '.ds-shell, main, .ds-top, .ds-inspector, .stock-toolbar, .ds-card',
        ),
      ]
        .filter((el) => el.scrollWidth > el.clientWidth + 1)
        .map((el) => el.className),
    )
    assert.deepEqual(overflow, [], String(width))
  }
  await p.reload()
  await p.locator('.ds-inspector').waitFor()
  assert.equal(await css(p.locator('html'), 'font-size'), '13px')
})
