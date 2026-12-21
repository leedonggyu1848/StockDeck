import { execFileSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { setTimeout as wait } from 'node:timers/promises'

function docker(...args) {
  return execFileSync('docker', args, {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim()
}

export async function postgres(test = false) {
  const name = test ? 'stockdeck-test-' + randomBytes(8).toString('hex') : 'stockdeck-postgres'
  let password
  if (!test) {
    mkdirSync('data', { recursive: true })
    docker('compose', 'up', '-d', '--wait', 'db')
    password = readFileSync('data/postgres.password', 'utf8').trim()
  } else {
    password = randomBytes(32).toString('hex')
    execFileSync(
      'docker',
      [
        'run',
        '-d',
        '--name',
        name,
        '-p',
        '127.0.0.1::5432',
        '-e',
        'POSTGRES_USER=stockdeck',
        '-e',
        'POSTGRES_PASSWORD',
        '--rm',
        '--tmpfs',
        '/var/lib/postgresql/data',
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
