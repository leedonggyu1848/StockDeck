import { chmod, lstat, mkdir, unlink } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { connect } from 'node:net'
import { once } from 'node:events'
import { bridge } from './bridge.mjs'
import { selectProvider } from './select.mjs'

process.umask(0o077)
const directory = resolve('.stockdeck-ai')
const socket = join(directory, 'chat.sock')
const state = join(process.env.XDG_STATE_HOME || join(homedir(), '.local/state'), 'stockdeck')
const cwd = join(state, 'empty')
await mkdir(directory, { recursive: true, mode: 0o700 })
const folder = await lstat(directory)
if (!folder.isDirectory() || folder.uid !== process.getuid())
  throw Error('AI 소켓 폴더의 소유자와 경로를 확인하세요.')
await chmod(directory, 0o700)
await mkdir(cwd, { recursive: true, mode: 0o700 })
const current = await lstat(socket).catch((error) => {
  if (error.code !== 'ENOENT') throw error
})
if (current) {
  if (!current.isSocket() || current.uid !== process.getuid())
    throw Error('AI 소켓 경로를 확인하세요.')
  const client = connect(socket)
  try {
    await once(client, 'connect')
    throw Error('StockDeck AI가 이미 실행 중이에요.')
  } catch (error) {
    if (error.code !== 'ECONNREFUSED') throw error
    await unlink(socket)
  } finally {
    client.destroy()
  }
}
const provider = await selectProvider(cwd)
const server = await bridge(provider, join(state, 'sessions'))
server.listen(socket)
await once(server, 'listening')
await chmod(socket, 0o600)
console.log(
  'StockDeck AI · ' +
    (provider.name === 'codex' ? 'Codex' : 'OpenAI API (별도 과금)') +
    ' 연결 대기 중',
)
function stop() {
  server.close()
  server.closeAllConnections()
}
process.once('SIGINT', stop)
process.once('SIGTERM', stop)
