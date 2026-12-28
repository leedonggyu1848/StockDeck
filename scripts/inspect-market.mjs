import { parseArgs } from 'node:util'
import { day } from '../src/market/format.ts'
import { issueText, qualitySummary } from '../src/market/quality.ts'

const { values } = parseArgs({
  options: { port: { type: 'string', default: '4173' }, json: { type: 'boolean' } },
})
const port = Number(values.port)
if (!Number.isInteger(port) || port < 1 || port > 65535) {
  console.error('포트 번호는 1부터 65535까지의 정수여야 합니다.')
  process.exitCode = 2
} else {
  try {
    const response = await fetch('http://127.0.0.1:' + port + '/api/v1/market/quality', {
      redirect: 'error',
      signal: AbortSignal.timeout(60000),
    })
    if (!response.ok) throw Error('검사 요청 실패')
    const report = await response.json()
    const result = qualitySummary(report)
    if (values.json) console.log(JSON.stringify({ ok: result.ok, ...report }))
    else {
      console.log(result.status)
      if (report.first != null)
        console.log(
          day(report.first) +
            ' – ' +
            day(report.through) +
            ' · ' +
            report.days +
            '거래일 · 조회 결과 0건인 날 ' +
            report.empty +
            '일',
        )
      for (const [key, value] of result.rows) console.log(key, value)
      for (const line of result.checks) console.log(line)
      for (const issue of report.issues) console.log(issueText(issue))
      for (const time of report.unchecked) console.log(day(time), '평일 조회 기록 없음')
      for (const row of report.exclusions)
        console.log(day(row.time), '가격 범위 미제공', row.codes.join(', '))
    }
    if (!result.ok) process.exitCode = 1
  } catch {
    console.error(
      '로컬 시세 검사에 실패했습니다. StockDeck 실행 상태와 포트, 앱 버전을 확인하세요.',
    )
    process.exitCode = 2
  }
}
