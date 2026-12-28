import { test } from 'node:test'
import assert from 'node:assert/strict'
import { reportCsv } from '../src/company/reportExport.ts'

const stock = { name: '=기업', code: '00999A' }
const first = {
  year: 2023,
  time: Date.UTC(2024, 2, 1, 18),
  receipt: '20240302000001',
  consolidated: true,
  sales: 100,
  profit: 15,
  net: null,
  margin: 15,
}
const source = (data) => ({ data, updated: first.time / 1000, warning: '비공개 오류 문구' })
function read(period, data) {
  const text = reportCsv(stock, period, source(data))
  assert.ok(text.startsWith('\uFEFF"종목코드"'))
  assert.doesNotMatch(text, /NaN|undefined|비공개 오류 문구/)
  const [header, ...rows] = text
    .slice(1)
    .split('\r\n')
    .map((line) => line.split(',').map((value) => value.replace(/^"|"$/g, '')))
  assert.equal(new Set(header).size, header.length)
  return rows.map((row) => {
    assert.equal(header.length, row.length)
    return Object.fromEntries(header.map((k, i) => [k, row[i]]))
  })
}
test('연간 CSV는 전년과 같은 기준만 비교하고 이익 전환과 현금흐름을 구분한다', () => {
  const data = [
    { ...first, year: 2025, consolidated: false },
    {
      ...first,
      year: 2024,
      sales: 120,
      profit: -6,
      margin: -5,
      details: { operating: 23.4, capex: 3.4, liabilities: 250, equity: 100 },
    },
    first,
  ]
  const [a, b, c] = read('연간', data)
  assert.equal(a['종목명'], "'=기업")
  assert.equal(a['공개 기준일(KST)'], '2024-03-02')
  assert.equal(a['매출액 비교 비고'], '전년 자료 없음')
  assert.match(a['조회 상태'], /저장 자료/)
  assert.equal(b['매출액 전년 대비(%)'], '20')
  assert.equal(b['영업이익 전년 대비(%)'], '')
  assert.equal(b['영업이익 비교 비고'], '적자 전환')
  assert.equal(b['영업이익률 전년 대비(%p)'], '-20')
  assert.equal(b['순이익 비교 비고'], '공시 값 부족')
  assert.equal(b['잉여현금흐름(억원)'], '20')
  assert.equal(b['부채비율(%)'], '250')
  assert.equal(c['매출액 비교 비고'], '연결·별도 기준 다름')
  assert.equal(c['영업이익률 전년 대비(%p)'], '')
  assert.throws(() => read('분기', data))
  assert.throws(() => read('연간', [first, first]))
})
test('최근 네 분기 CSV는 합산 기간과 원문 네 개 및 4분기 산식에 필요한 3분기 누적 원문을 보존한다', () => {
  const entries = Array.from({ length: 8 }, (_, i) => ({
    ...first,
    year: 2023 + Math.floor(i / 4),
    quarter: 1 + (i % 4),
    receipt: '2024030200000' + i,
    profit: i + 1,
  }))
  const quarterly = read('분기', entries)
  assert.equal(quarterly[1]['4분기 산식'], '')
  assert.match(quarterly[3]['4분기 계산용 3분기 원문'], /20240302000002$/)
  assert.equal(quarterly[4]['영업이익 전년 대비(%)'], '400')
  const rows = read('최근 4분기', entries)
  assert.equal(rows.length, 5)
  assert.match(rows[3]['4분기 산식'], /연간 − 3분기 누적/)
  assert.equal(rows[3]['시작 기간'], '2023년 4분기')
  assert.equal(rows[3]['종료 기간'], '2024년 3분기')
  assert.match(rows[3]['첫 분기 원문'], /20240302000003$/)
  assert.match(rows[3]['마지막 분기 원문'], /20240302000006$/)
  assert.match(rows[3]['4분기 계산용 3분기 원문'], /20240302000002$/)
  assert.equal(rows[4]['영업이익(억원)'], '26')
  assert.equal(rows[4]['영업이익 전년 대비(%)'], '160')
  assert.equal(rows[4]['영업이익률(%)'], '6.5')
  assert.equal(
    read(
      '최근 4분기',
      entries.filter((r) => r.quarter !== 4),
    ).length,
    0,
  )
})
