import { studyColors } from '../../ui/tokens/chart.ts'
import type { StockFlow } from '../../market/api.ts'
import { resources } from '../../market/data.ts'
import { benchmark, rollingComparison, type Benchmark } from '../analysis/compare.ts'
import type { Listing } from '../../market/catalog.ts'
import { alignHistory, annualHistory, dailyHistory, quarterReports } from '../../market/history.ts'
import { isIntraday, type Bar, type Interval } from '../../market/series.ts'
import { bollinger, ema, macd, rsi, sma, type Series } from './averages.ts'
import {
  extrema,
  atr,
  cci,
  channel,
  cloud,
  directional,
  hull,
  keltner,
  lag,
  mfi,
  obv,
  pair,
  parabolic,
  smooth,
  stochastic,
  supertrend,
  vwap,
  typical,
} from './technical.ts'
import { formula } from './formula.ts'

export const categories = [
  '이동평균',
  '추세',
  '모멘텀',
  '변동성',
  '거래량',
  '수급',
  '재무',
  '비교',
  '사용자 정의',
] as const
type Category = (typeof categories)[number]
export type PriceContext = {
  bars: readonly Bar[]
  close: number[]
  volume: number[]
  interval: Interval
  stock: Listing
  reference: Benchmark
  flows: (Flow | undefined)[]
  accounts: (Report | undefined)[]
}
type Calculation = (
  ctx: PriceContext,
  period: number,
  second: number,
  third: number,
  expression: string,
) => readonly Series[]
export type FlowKind = 'investor' | 'program' | 'short' | 'credit' | 'lending'
type Spec = {
  flowKind?: FlowKind
  lines?: readonly string[]
  color?: string
  domain?: [number, number]
  levels?: readonly number[]
  display?: 'volume' | 'macd' | 'cloud' | 'dots' | 'profile'
  unit?: string
}
type Placement = 'price' | 'strip'
function study<K extends string>(
  key: K,
  name: string,
  symbol: string,
  category: Category,
  placement: Placement,
  args: Record<string, number>,
  compute: Calculation,
  spec: Spec = {},
) {
  return {
    key,
    name,
    symbol,
    category,
    placement,
    fields: Object.keys(args),
    defaults: Object.values(args),
    compute,
    color: spec.color ?? studyColors.default,
    lines: spec.lines ?? [symbol],
    levels: spec.levels ?? [],
    domain: spec.domain,
    display: spec.display,
    flowKind: spec.flowKind,
    unit: spec.unit ?? '',
  }
}
const bounded: Spec = { domain: [0, 100], levels: [30, 70] }
const oscillator: Spec = { ...bounded, levels: [20, 80], lines: ['%K', '%D'] }
const bounds = { lines: ['상단', '중심', '하단'], color: studyColors.bands }
const mean = { 기간: 20 }
const n14 = { 기간: 14 }
const average = (ctx: PriceContext, n: number) => sma(ctx.close, n)
function rollingStrength(ctx: PriceContext, n: number) {
  return sma(
    ctx.close.map((v, i) => Number(v > (ctx.close[i - 1] ?? v)) * 100),
    n,
  ).map((x, i) => (i < n ? null : x))
}
type Flow = StockFlow & {
  foreignTotal: number | null
  instituteTotal: number | null
  retailTotal: number | null
}
function flow<K extends string>(
  key: K,
  name: string,
  field: keyof Flow,
  unit: string,
  flowKind: FlowKind,
) {
  return study(
    key,
    name,
    name,
    '수급',
    'strip',
    {},
    (ctx) => {
      return [ctx.flows.map((f) => f?.[field] ?? null)]
    },
    { unit, flowKind },
  )
}
type Report = {
  time: number
  eps: number | null
  bps: number | null
  sales: number | null
  profit: number | null
  margin: number | null
  roe: number | null
  dividend: number | null
  consensus?: number | null
}
function accounting<K extends string>(key: K, name: string, field: keyof Report, unit: string) {
  return study(
    key,
    name,
    name,
    '재무',
    'strip',
    {},
    (ctx) => [ctx.accounts.map((r) => r?.[field] ?? null)],
    { unit },
  )
}
const multiples = (accounts: (Report | undefined)[], field: 'eps' | 'bps', multipliers: number[]) =>
  multipliers.map((n) =>
    accounts.map((row) => (row && row[field] !== null && row[field] > 0 ? row[field] * n : null)),
  )

export const definitions = [
  study(
    'ma',
    '이동평균선',
    'MA',
    '이동평균',
    'price',
    { 단기: 5, 중기: 20, 장기: 60 },
    (ctx, a, b, c) => [a, b, c].map((n) => average(ctx, n)),
    { color: studyColors.ma, lines: ['단기', '중기', '장기'] },
  ),
  study('sma', '단순이동평균선', 'SMA', '이동평균', 'price', mean, (ctx, n) => [average(ctx, n)]),
  study(
    'ema',
    '지수이동평균선',
    'EMA',
    '이동평균',
    'price',
    { 기간: 12 },
    ({ close }, n) => [ema(close, n)],
    { color: studyColors.ema },
  ),
  study('wma', '가중이동평균선', 'WMA', '이동평균', 'price', mean, ({ close }, n) => [
    smooth(close, n, 'weighted'),
  ]),
  study('vwma', '거래량 가중이동평균', 'VWMA', '이동평균', 'price', mean, ({ bars, volume }, n) => [
    pair(
      sma(
        bars.map((b) => b.close * b.volume),
        n,
      ),
      sma(volume, n),
      (x, v) => x / v,
    ),
  ]),
  study('hma', '헐 이동평균선', 'HMA', '이동평균', 'price', mean, ({ close }, n) => [
    hull(close, n),
  ]),
  study(
    'boll',
    '볼린저 밴드',
    'BOLL',
    '변동성',
    'price',
    { 기간: 20, 표준편차: 2 },
    ({ close }, a, b) => bollinger(close, a, b),
    bounds,
  ),
  study('vol', '거래량', 'VOL', '거래량', 'strip', {}, (ctx) => [ctx.volume], {
    color: studyColors.vol,
    unit: '주',
    display: 'volume',
    lines: ['상승', '하락'],
  }),
  study(
    'rsi',
    '상대강도지수',
    'RSI',
    '모멘텀',
    'strip',
    n14,
    ({ close }, n) => [rsi(close, n)],
    bounded,
  ),
  study(
    'macd',
    '이동평균 수렴·확산',
    'MACD',
    '추세',
    'strip',
    { 단기: 12, 장기: 26, 시그널: 9 },
    ({ close }, a, b, c) => macd(close, a, b, c),
    { color: studyColors.macd, lines: ['MACD', '시그널', '히스토그램'], display: 'macd' },
  ),
  study(
    'adx',
    '평균 방향성 지수',
    'ADX',
    '추세',
    'strip',
    n14,
    ({ bars }, n) => [directional(bars, n).adx],
    { levels: [25] },
  ),
  study(
    'dmi',
    '방향성 지수',
    'DMI',
    '추세',
    'strip',
    n14,
    ({ bars }, n) => {
      const { plus, minus } = directional(bars, n)
      return [plus, minus]
    },
    { lines: ['+DI', '−DI'] },
  ),
  study(
    'supertrend',
    '슈퍼트렌드',
    'Supertrend',
    '추세',
    'price',
    { 기간: 10, 배수: 3 },
    ({ bars }, n, k) => supertrend(bars, n, k),
    { lines: ['상승', '하락'], color: studyColors.supertrend },
  ),
  study(
    'sar',
    '포물선형 SAR',
    'Parabolic SAR',
    '추세',
    'price',
    { '증분 (%)': 2, '최대 (%)': 20 },
    ({ bars }, a, b) => [parabolic(bars, a / 100, b / 100)],
    { display: 'dots' },
  ),
  study(
    'stoch',
    '스토캐스틱',
    'Stochastic',
    '모멘텀',
    'strip',
    { 기간: 14, K평활: 3, D평활: 3 },
    ({ bars, close }, a, b, c) => {
      const k = smooth(
        stochastic(
          close,
          bars.map((x) => x.high),
          bars.map((x) => x.low),
          a,
        ),
        b,
      )
      return [k, smooth(k, c)]
    },
    oscillator,
  ),
  study(
    'stochRsi',
    '스토캐스틱 RSI',
    'Stochastic RSI',
    '모멘텀',
    'strip',
    { RSI: 14, 기간: 14, 평활: 3 },
    ({ close }, a, b, c) => {
      const values = rsi(close, a),
        k = stochastic(values, values, values, b)
      return [k, smooth(k, c)]
    },
    oscillator,
  ),
  study('cci', '상품채널지수', 'CCI', '모멘텀', 'strip', mean, ({ bars }, n) => [cci(bars, n)], {
    levels: [-100, 100],
  }),
  study(
    'roc',
    '가격 변화율',
    'ROC',
    '모멘텀',
    'strip',
    { 기간: 12 },
    ({ close }, n) => [pair(close, lag(close, n), (v, b) => (v / b - 1) * 100)],
    { levels: [0], unit: '%' },
  ),
  study(
    'williams',
    '윌리엄스 %R',
    'Williams %R',
    '모멘텀',
    'strip',
    n14,
    ({ bars, close }, n) => [
      stochastic(
        close,
        bars.map((b) => b.high),
        bars.map((b) => b.low),
        n,
      ).map((v) => (v == null ? null : v - 100)),
    ],
    { domain: [-100, 0], levels: [-80, -20] },
  ),
  study('atr', '평균 진폭', 'ATR', '변동성', 'strip', n14, ({ bars }, n) => [atr(bars, n)]),
  study(
    'keltner',
    '켈트너 채널',
    'Keltner',
    '변동성',
    'price',
    { 기간: 20, ATR: 10, 배수: 2 },
    ({ bars }, a, b, c) => keltner(bars, a, b, c),
    bounds,
  ),
  study(
    'donchian',
    '돈치안 채널',
    'Donchian',
    '변동성',
    'price',
    mean,
    ({ bars }, n) => channel(bars, n),
    bounds,
  ),
  study('obv', '거래량 균형 지표', 'OBV', '거래량', 'strip', {}, ({ bars }) => [obv(bars)], {
    unit: '주',
  }),
  study(
    'vwap',
    '거래량 가중평균가격',
    'VWAP',
    '거래량',
    'price',
    {},
    ({ bars, interval }) => [vwap(bars, isIntraday(interval))],
    { color: studyColors.vwap },
  ),
  study('mfi', '자금흐름지수', 'MFI', '거래량', 'strip', n14, ({ bars }, n) => [mfi(bars, n)], {
    domain: [0, 100],
    levels: [20, 80],
  }),
  study(
    'profile',
    '매물대',
    'Volume Profile',
    '거래량',
    'price',
    { 구간: 24 },
    (ctx) => [ctx.volume],
    { display: 'profile', color: studyColors.profile },
  ),
  study(
    'ichimoku',
    '일목균형표',
    'Ichimoku',
    '추세',
    'price',
    { 전환: 9, 기준: 26, 선행: 52 },
    ({ bars }, a, b, c) => cloud(bars, a, b, c),
    { display: 'cloud', lines: ['전환', '기준', '선행 A', '선행 B', '후행'] },
  ),
  study(
    'envelope',
    '엔벨로프',
    'Envelope',
    '변동성',
    'price',
    { 기간: 20, '폭 (%)': 5 },
    (ctx, n, k) =>
      [k, 0, -k].map((d) => average(ctx, n).map((v) => (v === null ? null : v * (1 + d / 100)))),
    bounds,
  ),
  study(
    'disparity',
    '이격도',
    'Disparity',
    '모멘텀',
    'strip',
    mean,
    (ctx, n) => [pair(ctx.close, average(ctx, n), (a, b) => (a / b) * 100)],
    { levels: [100], unit: '%' },
  ),
  study(
    'psy',
    '투자심리선',
    'PSY',
    '모멘텀',
    'strip',
    { 기간: 12 },
    (ctx, n) => [rollingStrength(ctx, n)],
    bounded,
  ),
  flow('foreigner', '외국인 누적 순매수', 'foreignTotal', '억', 'investor'),
  flow('institution', '기관 누적 순매수', 'instituteTotal', '억', 'investor'),
  flow('individual', '개인 누적 순매수', 'retailTotal', '억', 'investor'),
  flow('foreignRate', '외국인 보유율', 'foreignRate', '%', 'investor'),
  study(
    'institutes',
    '기관별 순매수',
    '기관별',
    '수급',
    'strip',
    {},
    (ctx) => [
      ctx.flows.map((f) => f?.pension ?? null),
      ctx.flows.map((f) => f?.fund ?? null),
      ctx.flows.map((f) => f?.other ?? null),
    ],
    { lines: ['연기금', '투신', '기타 기관'], unit: '억', flowKind: 'investor' },
  ),
  flow('program', '프로그램 순매수', 'program', '억', 'program'),
  flow('shortRatio', '공매도 비중', 'shortRatio', '%', 'short'),
  flow('shortVolume', '공매도 거래량', 'shortVolume', '주', 'short'),
  flow('shortBalance', '공매도 잔고', 'shortBalance', '억', 'short'),
  flow('credit', '신용융자 잔고', 'credit', '억', 'credit'),
  flow('creditRate', '신용잔고율', 'creditRate', '%', 'credit'),
  flow('loan', '대차잔고', 'loan', '억', 'lending'),
  study(
    'amount',
    '거래대금',
    '거래대금',
    '수급',
    'strip',
    {},
    (ctx) => [
      ctx.bars.map((b) =>
        b.amount == null && ctx.stock.quote ? null : (b.amount ?? b.volume * typical(b)) / 1e8,
      ),
    ],
    { unit: '억' },
  ),
  study(
    'cap',
    '시가총액',
    '시가총액',
    '재무',
    'strip',
    {},
    (ctx) => [
      ctx.bars.map((bar) =>
        bar.cap !== undefined
          ? bar.cap / 1e8
          : ctx.stock.quote
            ? null
            : (bar.close * ctx.stock.capitalization) / ctx.stock.price,
      ),
    ],
    { unit: '억' },
  ),
  study(
    'perBand',
    'PER 밴드',
    'PER Band',
    '재무',
    'price',
    { 하단: 10, 중간: 15, 상단: 20 },
    (ctx, a, b, c) => multiples(ctx.accounts, 'eps', [a, b, c]),
    { ...bounds, lines: ['하단', '중간', '상단'] },
  ),
  study(
    'pbrBand',
    'PBR 밴드',
    'PBR Band',
    '재무',
    'price',
    { 하단: 1, 중간: 1.5, 상단: 2 },
    (ctx, a, b, c) => multiples(ctx.accounts, 'bps', [a, b, c]),
    { ...bounds, lines: ['하단', '중간', '상단'] },
  ),
  accounting('eps', '주당순이익 EPS', 'eps', '원'),
  accounting('sales', '매출액', 'sales', '억'),
  accounting('profit', '영업이익', 'profit', '억'),
  accounting('margin', '영업이익률', 'margin', '%'),
  accounting('roe', '자기자본이익률 ROE', 'roe', '%'),
  accounting('consensus', 'EPS 컨센서스', 'consensus', '원'),
  study(
    'yield',
    '배당수익률',
    '배당수익률',
    '재무',
    'strip',
    {},
    (ctx) => [
      ctx.accounts.map((r, i) =>
        r?.dividend != null ? (100 * r.dividend) / (ctx.close[i] ?? 1) : null,
      ),
    ],
    { unit: '%' },
  ),
  study(
    'relative',
    '상대강도 · 비교 대상',
    'RS',
    '비교',
    'strip',
    { 기간: 20 },
    ({ close, reference }, n) => [rollingComparison(close, reference.closes, n, 'strength')],
    { levels: [100] },
  ),
  study(
    'excess',
    '벤치마크 초과수익률',
    '초과수익',
    '비교',
    'strip',
    { 기간: 20 },
    ({ close, reference }, n) => [rollingComparison(close, reference.closes, n, 'excess')],
    { unit: '%p', levels: [0] },
  ),
  study(
    'correlation',
    '수익률 상관계수',
    'CORR',
    '비교',
    'strip',
    { 기간: 20 },
    ({ close, reference }, n) => [rollingComparison(close, reference.closes, n, 'correlation')],
    { domain: [-1, 1], levels: [0] },
  ),
  study(
    'drawdown',
    '기간 고점 대비 하락률',
    '고점 대비',
    '비교',
    'strip',
    { 기간: 60 },
    ({ close }, n) => [pair(close, extrema(close, n, 'max'), (x, peak) => 100 * (x / peak - 1))],
    { unit: '%' },
  ),
  study('custom', '사용자 정의', '수식', '사용자 정의', 'strip', {}, (ctx, _a, _b, _c, text) => [
    formula(text, ctx.bars),
  ]),
]

export type Definition = (typeof definitions)[number]
export type StudyId = Definition['key']
export function definition(key: StudyId) {
  const match = definitions.find((item) => item.key === key)
  if (!match) throw Error('등록되지 않은 지표')
  return match
}

export function priceContext(
  stock: Listing,
  interval: Interval,
  bars: readonly Bar[],
  initialReference?: Benchmark,
  trends?: readonly StockFlow[],
): PriceContext {
  let reference = initialReference
  let closes: number[] | undefined, volumes: number[] | undefined
  let daily: PriceContext['flows'] | undefined
  let accounts: PriceContext['accounts'] | undefined
  return {
    stock,
    bars,
    interval,
    get close() {
      closes ??= bars.map((b) => b.close)
      return closes
    },
    get volume() {
      volumes ??= bars.map((b) => b.volume)
      return volumes
    },
    get reference() {
      reference ??= benchmark(stock.market, { stock, interval, adjusted: true, ha: false })
      return reference
    },
    get flows() {
      if (!daily) {
        let foreignTotal = 0,
          instituteTotal = 0,
          retailTotal = 0
        const rows: readonly StockFlow[] = stock.quote ? (trends ?? []) : dailyHistory(stock)
        const cumulative = rows.map((row) => {
          foreignTotal += row.foreign ?? 0
          instituteTotal += row.institute ?? 0
          retailTotal += row.retail ?? 0
          return {
            ...row,
            foreignTotal: row.foreign == null ? null : foreignTotal,
            instituteTotal: row.institute == null ? null : instituteTotal,
            retailTotal: row.retail == null ? null : retailTotal,
          }
        })
        daily = alignHistory(cumulative, bars, interval, true)
        if (stock.quote && !isIntraday(interval))
          daily = daily.map((row, i) =>
            row?.time === (bars[i]?.endTime ?? bars[i]?.time) ? row : undefined,
          )
      }
      return daily
    },
    get accounts() {
      accounts ??= alignHistory<Report>(
        stock.quote
          ? annualHistory(resources(stock.code).financials.read().data?.data ?? [])
          : quarterReports(stock),
        bars,
        interval,
        !!stock.quote,
      )
      return accounts
    },
  }
}
