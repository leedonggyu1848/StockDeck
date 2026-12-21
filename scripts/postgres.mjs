import { execFileSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs'
import { setTimeout as wait } from 'node:timers/promises'

function docker(...args) {
  return execFileSync('docker', args, {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim()
}

export async function postgres(test = false) {
  const name = test ? 'stockdeck-test-' + randomBytes(8).toString('hex') : 'stockdeck-postgres'
  const file = 'data/postgres.password'
  const existing =
    docker('ps', '-a', '--filter', 'name=^/' + name + '$', '--format', '{{.Names}}') === name
  if (!test && !existing && !existsSync(file)) {
    mkdirSync('data', { recursive: true })
    writeFileSync(file, randomBytes(32).toString('hex'), { mode: 0o600, flag: 'wx' })
  }
  const password = test ? randomBytes(32).toString('hex') : readFileSync(file, 'utf8').trim()
  if (existing) {
    if (docker('inspect', '-f', '{{index .Config.Labels "stockdeck.local"}}', name) !== '1')
      throw Error('이미 사용 중인 컨테이너 이름입니다.')
    docker('start', name)
  } else {
    execFileSync(
      'docker',
      [
        'run',
        '-d',
        '--name',
        name,
        '--label',
        'stockdeck.local=1',
        '-p',
        '127.0.0.1::5432',
        '-e',
        'POSTGRES_USER=stockdeck',
        '-e',
        'POSTGRES_PASSWORD',
        ...(test
          ? ['--rm', '--tmpfs', '/var/lib/postgresql/data']
          : ['-v', 'stockdeck-pg17:/var/lib/postgresql/data']),
        'postgres:17',
      ],
      { env: { ...process.env, POSTGRES_PASSWORD: password } },
    )
  }
  const close = () => {
    if (test) docker('rm', '-f', name)
  }
  try {
    for (let i = 0; i < 120; i++) {
      try {
        docker('exec', name, 'pg_isready', '-h', '127.0.0.1', '-U', 'stockdeck')
        const port = docker('port', name, '5432/tcp').split(':').at(-1)
        const url = 'postgresql://stockdeck:' + password + '@127.0.0.1:' + port + '/stockdeck'
        if (!test) writeFileSync('data/postgres.url', url, { mode: 0o600 })
        return { url, close }
      } catch {
        await wait(250)
      }
    }
    throw Error('PostgreSQL 준비 시간 초과')
  } catch (e) {
    close()
    throw e
  }
}
