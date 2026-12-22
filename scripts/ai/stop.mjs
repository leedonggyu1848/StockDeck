import { request } from 'node:http'
import { once } from 'node:events'
import { resolve } from 'node:path'

// This endpoint is available on the owner-only socket and has no Rust route.
const req = request({
  socketPath: resolve('.stockdeck-ai/chat.sock'),
  method: 'POST',
  path: '/stop',
  agent: false,
  signal: AbortSignal.timeout(3000),
})
try {
  req.end()
  const [res] = await once(req, 'response')
  res.resume()
  if (res.statusCode !== 200) throw Error('StockDeck AI를 종료하지 못했어요.')
  console.log('StockDeck AI 연결을 종료했어요.')
} catch (error) {
  if (!['ENOENT', 'ECONNREFUSED'].includes(error.code)) throw error
  console.log('StockDeck AI가 실행 중이지 않아요.')
}
