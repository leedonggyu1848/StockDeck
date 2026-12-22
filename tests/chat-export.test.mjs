import assert from 'node:assert/strict'
import test from 'node:test'
import { csv, plotTable } from '../src/chat/export.ts'
test('표를 CSV로 내보낼 때 수식·쉼표·인용부호를 안전하게 처리하고 결측값을 유지한다', () => {
  const text = csv({
    columns: ['코드', '한,글', '"가격"'],
    rows: [
      ['005930', ' =1+1', -123],
      ['A', '@test', null],
    ],
  })
  assert.equal(text, '\uFEFF"코드","한,글","""가격"""\r\n"005930","\' =1+1",-123\r\n"A","\'@test",')
})
test('그래프 표는 모든 계열의 단위와 결측 지점을 유지한다', () => {
  const table = plotTable({
    title: '추이',
    unit: '원',
    labels: ['1월', '2월'],
    series: [
      { name: 'A', values: [1, null] },
      { name: 'B', values: [2, 3] },
    ],
  })
  assert.deepEqual(table.columns, ['항목', 'A (원)', 'B (원)'])
  assert.deepEqual(table.rows, [
    ['1월', 1, 2],
    ['2월', null, 3],
  ])
})
