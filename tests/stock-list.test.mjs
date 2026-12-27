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
