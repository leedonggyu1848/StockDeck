// Run the real chart functions against deterministic, synthetic minute bars.
import { createServer } from 'vite'
import { chromium } from 'playwright-core'
const server = await createServer({
  server: { host: '127.0.0.1', port: 0 },
  optimizeDeps: { include: ['react', 'react-dom/client'] },
})
await server.listen()
let browser
try {
  browser = await chromium.launch(
    process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' },
  )
  const page = await browser.newPage()
  await page.goto(server.resolvedUrls.local[0] + 'stockdeck.svg')
  const result = await page.evaluate(async () => {
    const { aggregate } = await import('/src/market/series.ts')
    const { mergeMinutes } = await import('/src/market/data.ts')
    const { rollingComparison, comparisons, alignCloses } =
      await import('/src/chart/analysis/compare.ts')
    const { geometry, indexForTime } = await import('/src/chart/geometry.ts')
    const { paintChart } = await import('/src/chart/paint.ts')
    const { palette } = await import('/src/chart/canvas.ts')
    const c = document.createElementNS('http://www.w3.org/1999/xhtml', 'canvas')
    const result = {}
    for (const n of [3000, 100000, 400000]) {
      const bars = Array.from({ length: n }, (_, i) => ({
        time: 1700000000000 + 60000 * i,
        open: 10,
        close: 10 + Math.sin(i),
        high: 12,
        low: 9,
        volume: i,
        endTime: 1700000000000 + 60000 * i,
      }))
      const x = bars.map((b) => b.close)
      const row = (result[n] = {})
      const run = (name, f) => {
        const times = []
        for (let i = 0; i < 6; i++) {
          const t = performance.now()
          f()
          if (i) times.push(performance.now() - t)
        }
        row[name] = Number(times.sort((a, b) => a - b)[2].toFixed(1))
      }
      run('agg', () => ['5분', '15분', '1시간'].map((u) => aggregate(bars, u)))
      const data = mergeMinutes(bars)
      const last = bars.at(-1)
      const next = Math.floor((last.time + 32400000) / 86400000) * 86400000 + 86400000
      run('refresh', () => mergeMinutes([{ ...last, time: next, endTime: next }], data, next))
      const samples = Array.from({ length: 1000 }, (_, i) => bars[Math.floor((i * n) / 1000)].time)
      run('lookup1000', () => samples.map((time) => indexForTime(bars, time, '1분')))
      run('align', () => alignCloses(bars, bars, '1분'))
      run('pan3', () =>
        comparisons(
          Array.from({ length: 3 }, () => ({ closes: x })),
          10,
          1,
          true,
        ),
      )
      run('corr20', () => rollingComparison(x, x, 20, 'correlation'))
      run('corr250', () => rollingComparison(x, x, 250, 'correlation'))
      const pal = palette()
      for (const count of [120, n])
        run(count === 120 ? 'draw120' : 'drawAll', () =>
          paintChart(
            c,
            geometry(
              { width: 1200, height: 650 },
              bars,
              [],
              { offset: 0, count },
              { interval: '1분' },
            ),
            '1분',
            pal,
          ),
        )
    }
    return result
  })
  console.table(result)
} finally {
  await browser?.close()
  await server.close()
}
