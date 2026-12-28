import { test } from 'node:test'
import assert from 'node:assert/strict'
import { newStockList, restoreStockList, listRows } from '../src/market/stockList.ts'
import { dayListings } from '../src/market/catalog.ts'
const stocks = dayListings(
  ['삼성전자', '테스트', '미거래', '삼성전기'].map((name, i) => ({
    time: 1,
    code: String(i),
    name,
    market: i === 1 ? 'KOSDAQ' : 'KOSPI',
    volume: i === 2 ? 0 : 1,
    rate: i === 1 ? -1 : 2.3,
    amount: 100 + i,
    capitalization: i === 3 ? 70000 : 450000,
  })),
)
const state = newStockList(stocks[0])
const stars = new Set(['0', '1', '2'])

test('종목 목록은 시장·초성·등락 구간·시총·관심을 함께 적용하고 미거래 종목을 제외한다', () => {
  const codes = (market, options, context) =>
    listRows(
      stocks,
      market,
      { ...state.options, order: '거래대금', ...options },
      stars,
      context,
    ).map((s) => s.code)
  assert.deepEqual(codes('전체', {}), ['3', '1', '0'])
  assert.deepEqual(codes('KOSPI', { query: 'ㅅㅅㅈ' }), ['3', '0'])
  assert.deepEqual(codes('전체', { onlyStars: true }), ['1', '0'])
  assert.deepEqual(codes('전체', { onlyStars: true, band: 5, size: '10조 이상' }), ['0'])
  assert.deepEqual(codes('전체', { table: '기간 비교' }), [])
  const context = { days: [1], activity: { 0: { changes: { 20: 8 } }, 1: { changes: { 20: -2 } } } }
  assert.deepEqual(codes('전체', { table: '기간 비교', ascending: true }, context), ['1', '0', '3'])
})
test('저장한 목록의 검색·정렬·페이지 조건만 복원하고 유효하지 않은 설정은 거절한다', () => {
  const saved = {
    ...state,
    page: 3,
    options: { ...state.options, query: 'ㅅㅅ', band: 0, onlyStars: true, sort: '5일 등락률' },
  }
  assert.deepEqual(restoreStockList({ ...saved, unused: true }, stocks[0]), saved)
  for (const bad of [
    { band: 7 },
    { band: -1 },
    { band: 2.2 },
    { size: 4 },
    { ascending: 1 },
    { table: '없음' },
    { filter: '없음' },
    { sort: '없음' },
    { query: [] },
    { onlyStars: 0 },
  ]) {
    assert.equal(
      restoreStockList({ ...saved, options: { ...saved.options, ...bad } }, stocks[0]),
      null,
    )
  }
  assert.equal(restoreStockList({ ...saved, page: -1 }, stocks[0]), null)
  assert.equal(restoreStockList({ ...saved, market: '모든 시장' }, stocks[0]), null)
})
test('수치 조건은 당일·기간 목록에 동일하게 적용되며 이전 배치에는 빈 조건을 채운다', () => {
  const current = {
    ...state,
    options: {
      ...state.options,
      ranges: [
        { field: '당일 등락률', min: 0, max: null, exclusive: false },
        { field: '20일 등락률', min: 2, max: 5, exclusive: true },
      ],
    },
  }
  const history = { days: [1], activity: { 0: { changes: { 20: 5 } }, 3: { changes: { 20: 2 } } } }
  for (const table of ['당일 시세', '기간 비교']) {
    const options = { ...current.options, table }
    assert.deepEqual(listRows(stocks, '전체', options, stars), [])
    assert.deepEqual(listRows(stocks, '전체', options, stars, history), [stocks[3]])
    assert.deepEqual(listRows(stocks, '전체', { ...options, onlyStars: true }, stars, history), [])
  }
  assert.deepEqual(restoreStockList(current, stocks[0]), current)
  assert.deepEqual(
    restoreStockList({ ...state, options: { ...state.options, ranges: undefined } }, stocks[0]),
    state,
  )
  assert.equal(
    restoreStockList({ ...state, options: { ...state.options, ranges: 'x' } }, stocks[0]),
    null,
  )
})
