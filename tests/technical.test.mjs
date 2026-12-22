import test from 'node:test'
import assert from 'node:assert/strict'
import {
  atr,
  anchoredVwap,
  channel,
  directional,
  profile,
  supertrend,
  smooth,
  vwap,
} from '../src/chart/studies/technical.ts'
import { formula, formulaError } from '../src/chart/studies/formula.ts'
import { definitions, defaultStudy } from '../src/chart/model.ts'
import { readStudies, copyStudy } from '../src/chart/studies/config.ts'
import { calculate } from '../src/chart/indicators.ts'
import { getBars } from '../src/market/mock.ts'
import { samsung } from '../src/market/catalog.ts'

const bars = Array.from({ length: 8 }, (_, i) => ({
  open: i + 2,
  high: i + 3,
  low: i + 1,
  close: i + 2,
  volume: i + 1,
  time: i,
}))

test('추세·변동성 계산과 매물대 거래량 보존', () => {
  assert.deepEqual(smooth([1, 2, 3, 4], 3, 'weighted'), [null, null, 14 / 6, 20 / 6])
  assert.deepEqual(atr(bars, 3), [null, null, 2, 2, 2, 2, 2, 2])
  assert.equal(directional(bars, 3).adx.at(-1), 100)
  assert.equal(channel(bars, 4)[1].at(-1), 7.5)
  assert.equal(supertrend(bars, 2, 1)[0].at(-1), 7)
  const profileSum = profile(bars, 22).levels.reduce((s, l) => s + l.volume, 0)
  assert.ok(Math.abs(profileSum - 36) < 1e-8)
})

test('Anchored VWAP은 지정 봉의 HLC3부터 거래량으로 가중하며 다른 거래일에도 이어진다', () => {
  const data = [
    { time: Date.UTC(2026, 9, 2, 6, 20), high: 800, low: 800, close: 800, volume: 1e6 },
    { time: Date.UTC(2026, 9, 2, 6, 25), high: 150, low: 60, close: 90, volume: 3 },
    { time: Date.UTC(2026, 9, 5), high: 150, low: 120, close: 150, volume: 1 },
    { time: Date.UTC(2026, 9, 5, 0, 5), high: 190, low: 190, close: 190, volume: 0 },
  ]
  assert.deepEqual(anchoredVwap(data, 1), [null, 100, 110, 110])
  assert.deepEqual(anchoredVwap(data, 2), [null, null, 140, 140])
  assert.deepEqual(anchoredVwap(data, 3), [null, null, null, null])
  assert.deepEqual(anchoredVwap(data, 0), vwap(data, false))
  assert.deepEqual(vwap(data, true).slice(-2), [140, 140])
})

test('사용자 수식의 연산 우선순위, 이동 구간, 결측값과 입력 경계', () => {
  assert.deepEqual(formula('2+C*3', bars).slice(0, 2), [8, 11])
  assert.deepEqual(formula('C>SMA(C, 3) AND RSI(2)>70', bars).slice(0, 4), [null, null, 1, 1])
  assert.deepEqual(
    formula('C / (O-C)', bars),
    bars.map(() => null),
  )
  assert.deepEqual(formula('LAG(H,2)-L', bars).slice(0, 3), [null, null, 0])
  for (const bad of [
    '',
    'alert(1)',
    'SMA(C, -1)',
    'MAX(C,251)',
    'C + H)',
    'constructor',
    'OPEN[0]',
    'LAG(C,0)',
  ])
    assert.ok(formulaError(bad))
})

test('전체 등록 지표의 기본값을 읽고 음수·양수 유한값과 결측을 구분한다', () => {
  const all = definitions.map(defaultStudy)
  assert.deepEqual(readStudies(all), all)
  for (const interval of ['일', '5분', '월']) {
    const bars = getBars(samsung, interval)
    const outputs = calculate(bars, all, samsung, interval)
    assert.equal(outputs.length, definitions.length)
    for (const output of outputs) {
      for (const line of output.lines) {
        assert.ok(line.length >= bars.length, output.key)
        assert.ok(
          line.every((x) => x === null || Number.isFinite(x)),
          output.key,
        )
        assert.ok(
          line.some((x) => x !== null),
          output.key,
        )
      }
    }
  }
  const two = [all[0], copyStudy(all[0])]
  assert.deepEqual(readStudies(two), two)
  assert.equal(readStudies([all[0], all[0]]), null)
})

test('지표 복제와 병합, 높이 조절, 최대화, 이전 저장 형식 복원', async () => {
  const { defaultStudy, copyStudy, readStudies } = await import('../src/chart/studies/config.ts')
  const { definition } = await import('../src/chart/studies/registry.ts')
  const { studyLayout, resizeStudies } = await import('../src/chart/studies/lanes.ts')
  const a = defaultStudy(definition('rsi'))
  const b = copyStudy(a)
  assert.notEqual(a.id, b.id)
  assert.notEqual(a.lane, b.lane)
  assert.deepEqual(readStudies([a, b]), [a, b])
  assert.equal(readStudies([a, a]), null)
  assert.equal(
    readStudies([{ key: 'rsi', periods: [10], color: '#123abc' }])[0].strokes[0].color,
    '#123abc',
  )
  const v = [a, b, { ...defaultStudy(definition('stoch')), lane: b.lane }]
  const first = studyLayout(v, 600)
  assert.equal(first.priceBottom, 360)
  const second = studyLayout(resizeStudies(v, first.bands, 600, 1, 40), 600)
  assert.equal(second.bands[1].height, 80)
  assert.equal(second.bands[0].height, 160)
  assert.equal(second.bands[1].items.length, 2)
  assert.equal(studyLayout(v, 600, b.lane).bands[0].height, 600)
})
