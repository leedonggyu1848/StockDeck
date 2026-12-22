import type { Listing } from '../market/catalog.ts'
import { dailyHistory, quarterReports } from '../market/history.ts'
import type { Annual, Earnings, FlowKind, Quarter, StockFlow } from '../market/api.ts'
import type { Bar } from '../market/series.ts'
import { trailingEarnings } from '../market/earnings.ts'

export const metrics = {
  price: ['주가', '원'],
  cap: ['시가총액', '억'],
  rank: ['시장 시총 순위', '위'],
  amount: ['거래대금', '억'],
  volume: ['거래량', '주'],
  turnover: ['회전율', '%'],
  shares: ['상장주식 수', '주'],
  issued: ['발행주식 수', '주'],
  treasury: ['자기주식 수', '주'],
  retired: ['누적 이익소각', '주'],
  buyback: ['자사주 취득액', '억'],
  netDebt: ['순차입금', '억'],
  coverage: ['이자보상배율', '배'],
  roic: ['ROIC', '%'],
  ebitda: ['EBITDA', '억'],
  enterprise: ['EV/EBITDA', '배'],
  sales: ['매출액', '억'],
  profit: ['영업이익', '억'],
  net: ['순이익', '억'],
  salesGrowth: ['매출 증가율', '%'],
  profitGrowth: ['영업이익 증가율', '%'],
  margin: ['영업이익률', '%'],
  netMargin: ['순이익률', '%'],
  grossMargin: ['매출총이익률', '%'],
  roe: ['ROE', '%'],
  roa: ['ROA', '%'],
  per: ['PER', '배'],
  pbr: ['PBR', '배'],
  psr: ['PSR', '배'],
  yieldE: ['이익수익률', '%'],
  eps: ['EPS', '원'],
  bps: ['BPS', '원'],
  dividend: ['주당배당금', '원'],
  yieldD: ['배당수익률', '%'],
  payout: ['배당성향', '%'],
  divGrowth: ['배당 증가율', '%'],
  assets: ['자산', '억'],
  liabilities: ['부채', '억'],
  equity: ['자본', '억'],
  cash: ['현금성 자산', '억'],
  inventory: ['재고자산', '억'],
  receivables: ['매출채권', '억'],
  debtRatio: ['부채비율', '%'],
  currentRatio: ['유동비율', '%'],
  operating: ['영업현금흐름', '억'],
  investing: ['투자현금흐름', '억'],
  financing: ['재무현금흐름', '억'],
  capex: ['유형자산 취득', '억'],
  fcf: ['잉여현금흐름', '억'],
  foreignRate: ['외국인 보유율', '%'],
  foreign: ['외국인 누적', '주'],
  institute: ['기관 누적', '주'],
  retail: ['개인 누적', '주'],
  pension: ['연기금 누적', '주'],
  shortRatio: ['공매도 비중', '%'],
  creditRate: ['신용잔고율', '%'],
  loan: ['대차잔고', '억'],
} as const
export type Key = keyof typeof metrics
export const flowKinds: Readonly<Partial<Record<Key, FlowKind>>> = {
  foreignRate: 'investor',
  foreign: 'investor',
  institute: 'investor',
  retail: 'investor',
  pension: 'investor',
  creditRate: 'credit',
  shortRatio: 'short',
  loan: 'lending',
}
export function indicatorFlowKinds(keys: Iterable<Key>) {
  const kinds = new Set<FlowKind>()
  for (const key of keys) {
    const kind = flowKinds[key]
    if (kind) kinds.add(kind)
  }
  return [...kinds].sort().join(',')
}
export const groups: Record<string, Key[]> = {
  '핵심 지표': [
    'price',
    'cap',
    'amount',
    'sales',
    'profit',
    'margin',
    'per',
    'pbr',
    'roe',
    'foreignRate',
    'institute',
    'creditRate',
  ],
  시장: ['price', 'cap', 'rank', 'amount', 'volume', 'turnover', 'shares'],
  성장성: ['sales', 'profit', 'net', 'salesGrowth', 'profitGrowth', 'eps', 'assets', 'equity'],
  수익성: ['grossMargin', 'margin', 'netMargin', 'roe', 'roa', 'roic'],
  가치평가: ['price', 'cap', 'per', 'pbr', 'psr', 'yieldE', 'eps', 'bps', 'ebitda', 'enterprise'],
  '재무 건전성': [
    'assets',
    'liabilities',
    'equity',
    'debtRatio',
    'currentRatio',
    'cash',
    'inventory',
    'receivables',
    'netDebt',
    'coverage',
  ],
  현금흐름: ['net', 'operating', 'investing', 'financing', 'capex', 'fcf'],
  주주환원: [
    'eps',
    'dividend',
    'yieldD',
    'payout',
    'divGrowth',
    'shares',
    'issued',
    'treasury',
    'buyback',
    'retired',
  ],
  수급: [
    'foreignRate',
    'foreign',
    'institute',
    'pension',
    'retail',
    'shortRatio',
    'creditRate',
    'loan',
  ],
}
export const presets: Record<string, Key[]> = {
  '주가와 실적': ['price', 'profit', 'eps'],
  '성장의 질': ['sales', 'margin'],
  기업가치: ['cap', 'net'],
  '수익성과 평가': ['roe', 'pbr'],
  '실적과 현금': ['net', 'operating'],
  '재고 사이클': ['sales', 'inventory'],
  '외국인 수급': ['price', 'foreignRate'],
  '신용 부담': ['price', 'creditRate'],
  주주환원: ['eps', 'dividend', 'payout'],
}
export type Basis = 'TTM' | '분기' | '연간'
type Report = Earnings & { quarter?: number }
type Value = number | null | undefined
type Values = Partial<Record<Key, Value>>
export type Point = {
  time: number
  prior?: Values
  report?: Report
  annual?: Annual
  values: Values
}
export const totals = ['foreign', 'institute', 'pension', 'retail'] as const
const ratio = (a: Value, b: Value, factor = 1) =>
  a != null && b != null && b > 0 ? (factor * a) / b : null
export const growth = (a: Value, b: Value) =>
  a != null && b != null && b > 0 ? (100 * (a - b)) / b : null
const period = (r: Report) => r.year * 4 + (r.quarter ?? 4)
function latest<T extends Report>(rows: readonly T[], time: number) {
  return rows.reduce<T | undefined>(
    (best, r) => (r.time <= time && (!best || period(r) >= period(best)) ? r : best),
    undefined,
  )
}

export function sampleHistory(
  stock: Listing,
  bars: readonly Bar[],
  basis: Basis,
  start = -Infinity,
) {
  const shares = (stock.capitalization * 1e8) / stock.price
  const reports = quarterReports(stock).map((r) => ({
    ...r,
    receipt: '',
    consolidated: true,
    net: (r.eps * shares) / 1e8,
  }))
  return history({
    bars: bars.map((b) => ({ ...b, cap: b.close * shares, amount: b.volume * b.close, shares })),
    annual: reports.filter((r) => r.quarter === 4),
    flows: dailyHistory(stock),
    basis,
    demoTTM: reports,
    start,
  })
}

// 주당 지표와 배당은 선택한 분기·TTM 기준과 무관하게 공개된 연간 실적을 사용한다.
function annualMetrics(
  annual: Annual | undefined,
  lastYear: Annual | undefined,
  close: number,
  marketCap: number | null,
): Values {
  const details = annual?.details
  return {
    eps: annual?.eps,
    bps: annual?.bps,
    roe: annual?.roe,
    per: ratio(close, annual?.eps),
    pbr: ratio(close, annual?.bps),
    psr: ratio(marketCap, annual?.sales),
    yieldE: ratio(annual?.eps, close, 100),
    dividend: annual?.dividend,
    yieldD: ratio(annual?.dividend, close, 100),
    payout: ratio(annual?.dividend, annual?.eps, 100),
    divGrowth: growth(annual?.dividend, lastYear?.dividend),
    ...details,
    enterprise: ratio(
      marketCap != null && details?.netDebt != null ? marketCap + details.netDebt : null,
      details?.ebitda,
    ),
    debtRatio: ratio(details?.liabilities, details?.equity, 100),
    fcf:
      details?.operating != null && details.capex != null
        ? details.operating - details.capex
        : null,
  }
}

type HistoryInput = {
  bars: readonly Bar[]
  annual: Annual[]
  quarters?: Quarter[]
  flows?: StockFlow[]
  basis: Basis
  demoTTM?: Quarter[]
  start?: number
  ranks?: Map<number, number>
}

export function history({
  bars,
  annual,
  quarters = [],
  flows = [],
  basis,
  demoTTM,
  start = -Infinity,
  ranks,
}: HistoryInput): Point[] {
  const trailing = demoTTM ?? trailingEarnings(quarters)
  const reports: Report[] = basis === '연간' ? annual : basis === '분기' ? quarters : trailing
  const byDay = new Map(flows.map((f) => [f.time, f]))
  const sums = { foreign: 0, institute: 0, retail: 0, pension: 0 }
  const result: Point[] = []
  let priorIndex = -1
  for (const { time, close, cap, volume, amount, shares } of bars) {
    const a = latest(annual, time),
      r = latest(reports, time)
    const marketCap = cap == null ? null : cap / 1e8
    const prev =
      r &&
      reports.find(
        (p) => period(p) === period(r) - 4 && p.consolidated === r.consolidated && p.time <= time,
      )
    const lastYear =
      a &&
      annual.find(
        (p) => p.year === a.year - 1 && p.time <= time && p.consolidated === a.consolidated,
      )
    const f = byDay.get(time)
    const values: Point['values'] = {
      price: close,
      rank: ranks?.get(time),
      cap: marketCap,
      volume,
      shares,
      amount: amount == null ? null : amount / 1e8,
      turnover: ratio(volume, shares, 100),
      sales: r?.sales,
      profit: r?.profit,
      net: r?.net,
      margin: r?.margin,
      netMargin: ratio(r?.net, r?.sales, 100),
      salesGrowth: growth(r?.sales, prev?.sales),
      profitGrowth: growth(r?.profit, prev?.profit),
      ...annualMetrics(a, lastYear, close, marketCap),
      foreignRate: f?.foreignRate,
      creditRate: f?.creditRate,
      shortRatio: f?.shortRatio,
      loan: f?.loan,
    }
    for (const key of totals) {
      const n = f?.[key]
      if (time >= start && n != null) values[key] = sums[key] += n
    }
    const cutoff = new Date(time)
    cutoff.setUTCFullYear(cutoff.getUTCFullYear() - 1)
    while ((result[priorIndex + 1]?.time ?? Infinity) <= cutoff.getTime()) priorIndex++
    const past = result[priorIndex]
    const prior: Values = {
      ...(past && cutoff.getTime() - past.time <= 7 * 86400000 ? past.values : {}),
      sales: prev?.sales,
      profit: prev?.profit,
      net: prev?.net,
      margin: prev?.margin,
      netMargin: ratio(prev?.net, prev?.sales, 100),
      eps: lastYear?.eps,
      bps: lastYear?.bps,
      roe: lastYear?.roe,
      dividend: lastYear?.dividend,
    }
    result.push({ time, report: r, annual: a, values, prior })
  }
  return result.filter((r) => r.time >= start)
}

export function normalize(rows: Point[], keys: Key[]) {
  const start = rows.findIndex((row) => keys.every((k) => row.values[k] != null))
  const base = rows[start]?.values
  if (!base || keys.some((k) => (base[k] ?? 0) <= 0)) return null
  return rows.map((r, i) => ({
    ...r,
    values: Object.fromEntries(
      keys.map((k) => [k, i < start ? null : ratio(r.values[k], base[k], 100)]),
    ),
  }))
}

export function changeAt(row: Point | undefined, key: Key) {
  const previous = row?.prior?.[key],
    current = row?.values[key]
  if (current == null || previous == null || totals.some((t) => t === key)) return null
  if (key === 'rank') return previous - current
  const unit = metrics[key][1]
  return unit === '%' || unit === '배' ? current - previous : growth(current, previous)
}
