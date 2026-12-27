import { test } from 'node:test'
import assert from 'node:assert/strict'
import { filingList, indexFilings, filingsCsv } from '../src/company/filingList.ts'

const day = Date.UTC(2025, 1, 7)
const entry = (title, i, filer = '테스트', time = day) => ({
  title,
  filer,
  time,
  receipt: String(20250207000001 + i),
})
const data = [
  entry('현금ㆍ현물배당결정', 0, '갑'),
  entry('자기주식 취득 결정', 1),
  entry('현금ㆍ현물배당결정', 2, '을'),
  entry('[기재정정]현금ㆍ현물배당결정', 3),
  entry('연결재무제표기준영업(잠정)실적(공정공시)', 4),
  entry('기업설명회(IR)개최(안내공시)', 5),
  entry('현금ㆍ현물배당결정', 6, '갑', day - 86400000),
  entry('다른 보고서', 7, '테스트증자'),
]
const list = (q = '', topic = '전체') => filingList(indexFilings(data), q, topic)
test('같은 접수일과 같은 제목만 모으고, 원래 접수번호와 정정 공시는 보존한다', () => {
  const { rows, groups } = list()
  assert.deepEqual(rows, data)
  assert.equal(groups.length, 7)
  assert.deepEqual(groups[0].items, [data[0], data[2]])
  assert.equal(groups[1].first, data[1])
  assert.equal(list('현물배당 을').rows[0], data[2])
  assert.equal(list('배당 갑').groups.length, 2)
})
test('주제는 공시명에만 적용하고 검색어는 구두점과 대소문자를 정리해 제출인까지 찾는다', () => {
  const { counts, rows } = list('배당', '정정·취소')
  assert.equal(counts.get('배당·자사주'), 4)
  assert.equal(counts.get('정정·취소'), 1)
  assert.deepEqual(rows, [data[3]])
  assert.equal(list('', '증자·감자·사채').rows.length, 0)
  assert.equal(list('  ir 개최  ').rows[0], data[5])
  assert.equal(list('영업 잠정실적', '실적·정기보고').rows[0], data[4])
  assert.equal(list('현금현물', '배당·자사주').rows.length, 4)
  assert.equal(list('자기주식취득').rows[0], data[1])
})
test('공시 CSV는 묶음을 풀어 원문을 모두 넣고 제출인이 수식으로 읽히지 않게 한다', () => {
  const csv = filingsCsv('005930', [...list().rows, entry('공시, 이름', 9, '=외부값')])
  assert.equal(csv.split('\r\n').length, 10)
  assert.match(csv, /"005930","2025-02-07"/)
  assert.match(csv, /"공시, 이름","'=외부값"/)
  for (const r of data) assert.ok(csv.includes('rcpNo=' + r.receipt))
})
