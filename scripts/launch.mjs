import { spawn } from 'node:child_process'
import { preview } from 'vite'

const server = await preview({ preview: { host: '127.0.0.1', port: 4173, strictPort: true } })
server.printUrls()
const url = server.resolvedUrls.local[0]
const browsers = ['google-chrome', 'chromium', 'chromium-browser']

function openWindow() {
  const browser = browsers.shift()
  const instance = browser
    ? spawn(browser, [`--app=${url}`, '--window-size=1440,900'], { stdio: 'ignore' })
    : spawn(process.platform === 'darwin' ? 'open' : 'xdg-open', [url], { stdio: 'ignore' })
  instance.once('error', () => {
    if (browser) openWindow()
    else console.warn('브라우저에서 위 주소를 열어 주세요.')
  })
}
openWindow()
