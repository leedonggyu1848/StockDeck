import test from 'node:test'
import assert from 'node:assert/strict'
import { defaults, simulate } from '../src/chart/analysis/simulation/simulate.ts'
import { grid, optimize, requested } from '../src/chart/analysis/simulation/research.ts'
import { backtest } from '../src/chart/analysis/backtest.ts'
import { formula } from '../src/chart/studies/formula.ts'
import { dayMs } from '../src/market/series.ts'
const start = Date.UTC(2025, 0, 6)
const data = (prices, code = 'a') => ({
  code,
  extra: new Map(),
  bars: prices.map((close, i) => ({
    time: start + i * dayMs,
    close,
    open: close,
    high: close + 1,
    low: close - 1,
    volume: 100,
  })),
})
const plan = (settings = {}, buy = '1', sell = '0') => ({
  name: 'test',
  buy,
  sell,
  settings: { ...defaults, capital: 1000, ...settings },
  cost: 0,
})
function run(asset, p) {
  return simulate([asset], asset.bars[1].time, asset.bars.at(-1).time, p)
}
test('기본 설정에서는 기존 시뮬레이션과 동일한 체결과 성과를 낸다', () => {
  const a = data([120, 100, 90, 80, 130, 110])
  const p = { ...plan({}, 'C>100', 'C<100'), cost: 0.7 }
  const r = run(a, p),
    old = backtest(a.bars, [1, 5], p, p.cost)
  assert.ok(Math.abs(r.stats.profit - old.active.profit) < 1e-8)
  assert.ok(Math.abs(r.stats.drawdown - old.active.drawdown) < 1e-8)
  assert.deepEqual(
    r.fills.map(({ time, price, side }) => ({ time, price, side })),
    old.fills,
  )
  assert.equal(run(a, plan({}, '1', '1')).fills.length, 0)
})
test('분할 진입과 청산, 정수 수량, 잔여 평가', () => {
  const a = data([100, 100, 100, 110, 120])
  const r = run(
    a,
    plan({ weight: 40, entries: 2, exit: 50, integer: true }, 'LAG(C,1)=100 AND C=100', 'C>100'),
  )
  assert.deepEqual(
    r.fills.map((f) => f.qty),
    [4, 3, 4],
  )
  assert.equal(r.positions[0].qty, 3)
  assert.equal(r.stats.winRate, 100)
  assert.equal(r.stats.closed, 1)
})
test('손절, 익절, 추적 손절, 보유 기간은 다음 시가에 적용한다', () => {
  for (const [settings, prices, reason] of [
    [{ stop: 5 }, [100, 100, 90, 80], '손절'],
    [{ take: 5 }, [100, 100, 110, 115], '익절'],
    [{ trail: 5 }, [100, 100, 115, 105, 101], '추적 손절'],
    [{ holding: 2 }, [100, 100, 100, 101], '보유 기간'],
  ]) {
    const r = run(data(prices), plan(settings))
    assert.equal(r.fills[1].reason, reason)
    assert.equal(r.fills[1].price, prices.at(-1))
  }
})
test('지정가 미도달, 거래량과 잔량 한도, 종가 청산 비용', () => {
  const a = data([100, 100, 100])
  assert.equal(run(a, plan({ limit: 2 })).fills.length, 0)
  const r = run(a, plan({ limit: 1, participation: 5, depth: 3, liquidate: true, tax: 1 }))
  assert.equal(r.fills[0].qty, 3)
  assert.equal(r.fills[0].price, 99)
  assert.equal(r.fills[1].fees, 3)
  assert.equal(r.stats.balance, 1000)
})
test('배당, 공매도와 레버리지, 차입 비용, 파산을 반영한다', () => {
  const a = data([100, 100, 90])
  a.dividends = new Map([[start + dayMs * 2, 1]])
  const p = plan({ leverage: 2, short: true, finance: 36.5, liquidate: true }, '0', '1')
  const r = run(a, p)
  assert.equal(r.dividends, -20)
  assert.equal(r.financing, 2)
  assert.equal(r.stats.balance, 1178)
  assert.equal(r.stats.realized, 200)
  assert.equal(run(data([100, 100, 200]), p).ruined, true)
})
test('동시 진입은 계좌 한도를 공유하고 다른 종목의 거래 공백을 유지한다', () => {
  const a = data([100, 100, 110]),
    b = data([50, 50, 50], 'b')
  b.bars.pop()
  const r = simulate([a, b], start + dayMs, start + dayMs * 2, plan())
  assert.deepEqual(
    r.fills.map((f) => f.qty),
    [5, 10],
  )
  assert.equal(r.stats.balance, 1050)
})
test('상위 주기에는 완결된 봉만 사용하고 확장 필드의 결측값은 유지한다', () => {
  const a = data([1, 2, 3, 4, 5, 6, 7, 8, 9])
  assert.deepEqual(formula('WEEK(C)', a.bars, a.extra), [
    null,
    null,
    null,
    null,
    null,
    null,
    null,
    7,
    7,
  ])
  a.extra.set('PER', [null, 11, 9, 9, 9, 9, 9, 9, 9])
  assert.deepEqual(formula('LAG(PER,1)<10', a.bars, a.extra).slice(0, 4), [null, null, 0, 1])
  assert.throws(() => formula('PER', a.bars))
  assert.throws(() => requested([plan({}, 'DAY(C)')], '주'))
})
test('검증 구간의 가격을 바꾸어도 학습 순위와 선택 후보는 같다', () => {
  const candidates = grid(plan({}, 'C > PARAM', 'C < PARAM'), '50,150')
  const results = [90, 150].map((last) =>
    optimize(data([100, 100, 110, 120, 130, last]), [0, 5], candidates, 50),
  )
  assert.deepEqual(results[0].rows, results[1].rows)
  assert.equal(results[0].result.times[0], start + 3 * dayMs)
  assert.notEqual(results[0].result.stats.profit, results[1].result.stats.profit)
})
test('수익률의 월·연도 경계와 연속 손실은 청산별로 집계한다', async () => {
  const { summarize } = await import('../src/chart/analysis/simulation/performance.ts')
  const r = summarize(
    [Date.UTC(2024, 11, 31), Date.UTC(2025, 0, 2), Date.UTC(2025, 0, 3)],
    [100, 110, 99, 108.9],
    [{ pnl: -10 }, { pnl: -20 }, { pnl: 30 }],
  )
  assert.equal(r.months['2024.12'], 1.1)
  assert.ok(Math.abs(r.years['2025'] - 0.99) < 1e-8)
  assert.equal(r.maxLosses, 2)
  assert.equal(r.factor, 1)
  assert.equal(r.payoff, 2)
  assert.ok(Math.abs(r.drawdown + 10) < 1e-8)
})
test('다종목 준비 구간을 압축해도 직전 신호와 결과가 유지된다', async () => {
  const { prepare } = await import('../src/chart/analysis/simulation/simulate.ts')
  const a = data([100, 101, 102, 103, 104, 105])
  const p = plan({}, 'C>SMA(C,3)', '0')
  const from = a.bars[3].time,
    through = a.bars[4].time
  const compressed = prepare(a, p, from, through)
  assert.equal(compressed.bars.length, 3)
  assert.deepEqual(simulate([compressed], from, through, p), simulate([a], from, through, p))
})

test('전략의 첫 주문까지 필요한 준비 봉 수와 전체 누적식을 구분해 실행 결과를 보존한다', async () => {
  const { dailyWarmup } = await import('../src/chart/analysis/simulation/research.ts')
  const a = data(Array.from({ length: 680 }, (_, i) => 100 + Math.round(Math.cos(i / 3) * 13)))
  const first = 480,
    last = 655
  for (const [buy, sell, n] of [
    ['1', '0', 1],
    ['SMA(C,20)>SMA(C,60)', 'LAG(C,3)<C', 60],
    ['LAG(MAX(C,20),7)>C', 'ABS(C-LAG(C,3))>3', 27],
    ['WMA(C,10)>C', 'MIN(L,8)<90', 10],
    ['RSI(14)<30', '0', null],
    ['EMA(C,25)>C', '0', null],
    ['WEEK(C)>C', '0', null],
    ['FOREIGN>0', '0', null],
  ]) {
    const p = plan({}, buy, sell)
    assert.equal(dailyWarmup(p), n)
    if (n === null) continue
    const simulateRange = (bars) =>
      simulate([{ ...a, bars }], a.bars[first].time, a.bars[last].time, p)
    assert.deepEqual(simulateRange(a.bars.slice(first - n, last + 1)), simulateRange(a.bars))
  }
})
