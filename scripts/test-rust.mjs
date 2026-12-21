import { spawnSync } from 'node:child_process'
import { postgres } from './postgres.mjs'
const pg = process.env.STOCKDECK_TEST_DATABASE_URL ? undefined : await postgres(true)
try {
  const result = spawnSync(
    'cargo',
    ['test', '--locked', '--manifest-path', 'backend/Cargo.toml', ...process.argv.slice(2)],
    {
      stdio: 'inherit',
      env: {
        ...process.env,
        STOCKDECK_TEST_DATABASE_URL: pg?.url ?? process.env.STOCKDECK_TEST_DATABASE_URL,
      },
    },
  )
  process.exitCode = result.status ?? 1
} finally {
  pg?.close()
}
