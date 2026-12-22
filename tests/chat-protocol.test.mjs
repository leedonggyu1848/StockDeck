import assert from 'node:assert/strict'
import test from 'node:test'
import { answerSchema, requestSchema, querySchema } from '../src/chat/protocol.ts'

const accepts = (...blocks) => answerSchema.safeParse({ markdown: '예시', blocks }).success
test('채팅 표와 차트의 크기와 값을 검사한다', () => {
  const table = {
    type: 'table',
    title: '시세',
    columns: ['종목', '가격'],
    rows: [['005930', null]],
  }
  const plot = {
    type: 'plot',
    title: '추이',
    kind: 'line',
    unit: '원',
    labels: ['1월', '2월'],
    series: [{ name: '가격', values: [1, null] }],
  }
  assert.ok(accepts(table, plot))
  assert.ok(!accepts({ ...table, rows: [[0]] }))
  assert.ok(!accepts({ ...plot, kind: 'pie' }))
  assert.ok(!accepts({ ...plot, series: [{ name: '가격', values: [0, Infinity] }] }))
  assert.ok(!accepts({ ...plot, labels: ['1월'] }))
  assert.ok(!accepts(...Array.from({ length: 17 }, () => ({ ...plot }))))
})

test('모델 출력으로 코드 실행, 임의 주소, 다른 스레드나 파일에 접근할 수 없다', () => {
  const action = (step) => ({ type: 'action', label: '열기', steps: [step] })
  const company = { type: 'company', code: '01999K', section: '재무' }
  assert.ok(accepts(action(company)))
  assert.ok(!accepts(action({ ...company, url: 'file:///tmp/' })))
  assert.ok(!accepts(action({ type: 'shell', command: 'ls' })))
  assert.ok(!accepts(action({ ...company, code: '../../' })))
  assert.ok(
    !querySchema.safeParse({
      kind: 'fetch',
      subject: 'https://example.org',
      interval: null,
      count: null,
      until: null,
    }).success,
  )
  const input = {
    question: '가격은?',
    session: null,
    context: { mode: 'live', code: '005930', name: '삼성전자', charts: [] },
  }
  assert.ok(requestSchema.safeParse(input).success)
  assert.ok(requestSchema.safeParse({ ...input, model: 'test-model.1' }).success)
  for (const model of ['', 'a'.repeat(129), '--model', '../test', false, {}])
    assert.ok(!requestSchema.safeParse({ ...input, model }).success)
  assert.ok(!requestSchema.safeParse({ ...input, threadId: 'other' }).success)
  assert.ok(!requestSchema.safeParse({ ...input, question: ' '.repeat(100) }).success)
})
