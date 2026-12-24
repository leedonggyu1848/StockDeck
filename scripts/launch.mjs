import { postgres } from './postgres.mjs'
import { readFileSync, existsSync } from 'node:fs'
import { parseEnv } from 'node:util'
import { spawn } from 'node:child_process'
import { createInterface } from 'node:readline'
import { createServer } from 'vite'

if (!(
  process.env.STOCKDECK_DATABASE_URL ||
  (existsSync('.env') && parseEnv(readFileSync('.env', 'utf8')).STOCKDECK_DATABASE_URL)
))
  await postgres()
const dev = process.argv.includes('--dev')
const backend = spawn(
  'cargo',
  ['run', '--locked', '--manifest-path', 'backend/Cargo.toml', ...(dev ? [] : ['--release'])],
  {
    stdio: ['inherit', 'pipe', 'inherit'],
    env: dev ? { ...process.env, STOCKDECK_PORT: '0' } : process.env,
  },
)
let vite
let stopping = false

function stop() {
  if (stopping) return
  stopping = true
  backend.kill('SIGINT')
}
process.once('SIGINT', stop)
process.once('SIGTERM', stop)
backend.once('error', () => {
  console.error('Rust의 cargo를 실행할 수 없습니다. Rust 설치 상태를 확인하세요.')
  process.exitCode = 1
})
backend.once('exit', async (code) => {
  if (!stopping) process.exitCode = code ?? 1
  stopping = true
  await vite?.close()
})

async function ready(url) {
  if (dev) {
    vite = await createServer({
      server: { host: '127.0.0.1', proxy: { '/api': { target: url, changeOrigin: false } } },
    })
    if (stopping) return vite.close()
    await vite.listen()
    vite.printUrls()
  } else if (process.argv.includes('--open')) openWindow(url)
}

const lines = createInterface({ input: backend.stdout })
lines.on('line', (line) => {
  const isAddress = /^http:\/\/127\.0\.0\.1:\d+\/$/.test(line)
  // 개발할 때는 프록시가 연결된 Vite 주소만 사용자에게 안내한다.
  if (!dev || !isAddress) console.log(line)
  if (!isAddress) return
  ready(line).catch((error) => {
    console.error(error.message)
    process.exitCode = 1
    stop()
  })
})

const browsers = ['google-chrome', 'chromium', 'chromium-browser']
function openWindow(url) {
  const browser = browsers.shift()
  const instance = browser
    ? spawn(browser, [`--app=${url}`, '--window-size=1440,900'], { stdio: 'ignore' })
    : spawn(process.platform === 'darwin' ? 'open' : 'xdg-open', [url], { stdio: 'ignore' })
  instance.once('error', () => {
    if (browser) openWindow(url)
    else console.warn('브라우저에서 위 주소를 열어 주세요.')
  })
  instance.unref()
}
