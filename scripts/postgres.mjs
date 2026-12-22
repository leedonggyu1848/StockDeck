import { execFileSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { setTimeout as wait } from 'node:timers/promises'

function docker(...args) {
  return execFileSync('docker', args, {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim()
}

export async function postgres(test = false) {
  const name = test ? 'stockdeck-test-' + randomBytes(8).toString('hex') : 'stockdeck-postgres'
  // Linux의 임시 DB는 포트 포워딩 없이 이 테스트 프로세스만 접근한다.
  const temp = test && process.platform === 'linux' ? mkdtempSync('/tmp/stockdeck-pg-') : null
  const socket = temp && temp + '/socket'
  let password
  if (!test) {
    mkdirSync('data', { recursive: true })
    docker('compose', 'up', '-d', '--wait', 'db')
    password = readFileSync('data/postgres.password', 'utf8').trim()
  } else {
    password = randomBytes(32).toString('hex')
    if (socket) {
      mkdirSync(socket)
      // 0700인 부모 폴더 안에서 컨테이너의 postgres 사용자에게만 경로를 공유한다.
      chmodSync(socket, 0o777)
    }
    try {
      execFileSync(
        'docker',
        [
          'run',
          '-d',
          '--name',
          name,
          ...(socket
            ? ['--network', 'none', '-v', socket + ':/stockdeck']
            : ['-p', '127.0.0.1::5432']),
          '-e',
          'POSTGRES_USER=stockdeck',
          '-e',
          'POSTGRES_PASSWORD',
          '--rm',
          '--tmpfs',
          '/var/lib/postgresql/data',
          'postgres:17',
          ...(socket
            ? ['postgres', '-c', 'unix_socket_directories=/var/run/postgresql,/stockdeck']
            : []),
        ],
        { env: { ...process.env, POSTGRES_PASSWORD: password } },
      )
    } catch (error) {
      if (temp) rmSync(temp, { recursive: true, force: true })
      throw error
    }
  }
  const close = () => {
    if (test) docker('rm', '-f', name)
    if (temp) rmSync(temp, { recursive: true, force: true })
  }
  try {
    for (let i = 0; i < 120; i++) {
      try {
        docker('exec', name, 'pg_isready', '-h', '127.0.0.1', '-U', 'stockdeck')
        if (socket)
          return { socket, url: 'host=' + socket + ' user=stockdeck dbname=stockdeck', close }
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
