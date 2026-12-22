import { dayMs, type Bar, type Interval } from '../../../market/series.ts'
import type { Fill, OrderRules } from '../backtest.ts'
import { formula } from '../../studies/formula.ts'
import type { Series } from '../../studies/averages.ts'
import { summarize } from './performance.ts'

export const defaults = {
  capital: 10000000,
  weight: 100,
  exit: 100,
  entries: 1,
  leverage: 1,
  integer: false,
  short: false,
  stop: 0,
  take: 0,
  trail: 0,
  holding: 0,
  limit: 0,
  participation: 0,
  tax: 0,
  slip: 0,
  depth: 0,
  finance: 0,
  liquidate: false,
}
export type Settings = typeof defaults
export type Plan = OrderRules & { name: string; cost: number; settings: Settings }
export type Asset = {
  code: string
  interval?: Interval
  signals?: { buy: Series; sell: Series }
  bars: readonly Bar[]
  extra: Map<string, Series>
  dividends?: Map<number, number>
}
export type Execution = Fill & {
  code: string
  qty: number
  reason: string
  pnl?: number
  days?: number
  fees: number
}
export function validate(plan: Plan) {
  const s = plan.settings
  if (!Number.isFinite(plan.cost) || plan.cost < 0 || plan.cost >= 100)
    throw Error('편도 비용을 확인하세요.')
  for (const [key, d] of Object.entries(defaults)) {
    const v = s[key as keyof Settings]
    if (typeof d !== typeof v || (typeof v === 'number' && (!Number.isFinite(v) || v < 0)))
      throw Error('매매 설정에 유효한 값을 입력하세요.')
  }
  if (
    !s.capital ||
    !s.weight ||
    s.weight > 100 ||
    !s.exit ||
    s.exit > 100 ||
    s.participation > 100 ||
    !Number.isInteger(s.entries) ||
    !s.entries ||
    !Number.isInteger(s.holding) ||
    s.leverage < 1 ||
    s.limit >= 100 ||
    s.slip >= 100 ||
    s.tax + plan.cost >= 100
  )
    throw Error(
      '비중은 0 초과 100% 이하, 참여율은 0~100%, 레버리지는 1 이상, 진입 횟수와 보유 봉 수는 정수로 지정하세요.',
    )
}

// 전체 종목을 함께 계산할 때 준비 구간의 봉과 지표를 종목별로 해제한다.
export function prepare(asset: Asset, plan: Plan, start: number, end: number): Asset {
  const { bars, extra } = asset
  const first = Math.max(0, bars.findIndex((b) => b.time >= start) - 1)
  const stop = bars.findLastIndex((b) => b.time <= end) + 1
  const signal = (rule: string) => formula(rule, bars, extra).slice(first, stop)
  return {
    ...asset,
    bars: bars.slice(first, stop),
    extra: new Map(),
    signals: { buy: signal(plan.buy), sell: signal(plan.sell) },
  }
}

export function simulate(assets: Asset[], start: number, end: number, plan: Plan) {
  validate(plan)
  const s = plan.settings,
    fee = plan.cost / 100
  const fills: Execution[] = [],
    times: number[] = [],
    curve = [s.capital],
    hold = [s.capital]
  let cash = s.capital,
    priorTime = start,
    dividends = 0,
    financing = 0,
    ruined = false
  const interval = assets[0]?.interval
  const periods = interval === '주' ? 52 : interval === '월' ? 12 : 252
  const book = assets.map(({ code, bars, extra, dividends, signals }) => {
    const buy = signals?.buy ?? formula(plan.buy, bars, extra),
      sell = signals?.sell ?? formula(plan.sell, bars, extra)
    const index = bars.findIndex((b) => b.time >= start)
    return {
      code,
      bars,
      dividends,
      buy,
      sell,
      index: index < 0 ? bars.length : index,
      qty: 0,
      avg: 0,
      basis: 0,
      opened: 0,
      entries: 0,
      age: 0,
      best: 0,
      mark: 0,
      risk: '',
      benchmark: 0,
      income: 0,
      filled: 0,
    }
  })
  type Position = (typeof book)[number]
  const equity = () => book.reduce((sum, p) => sum + p.qty * p.mark, cash)
  const gross = () => book.reduce((sum, p) => sum + Math.abs(p.qty) * p.mark, 0)
  function exitReason(p: Position, close: number) {
    const sign = Math.sign(p.qty)
    const change = sign * (close / p.avg - 1) * 100
    if (s.stop && change <= -s.stop) return '손절'
    if (s.take && change >= s.take) return '익절'
    if (s.trail && sign * (close / p.best - 1) * 100 <= -s.trail) return '추적 손절'
    return s.holding && p.age >= s.holding ? '보유 기간' : ''
  }

  function execute(
    p: Position,
    b: Bar,
    {
      dir,
      amount,
      reason,
      closing,
      atClose = false,
    }: {
      dir: number
      amount: number
      reason: string
      closing: boolean
      atClose?: boolean
    },
  ) {
    const ref = p.bars[p.index - 1]?.close
    const limit = !reason && s.limit && ref ? ref * (1 - (dir * s.limit) / 100) : null
    if (limit != null && (dir === 1 ? b.low > limit : b.high < limit)) return
    let price = (atClose ? b.close : b.open) * (1 + (dir * s.slip) / 100)
    if (limit != null) price = dir === 1 ? Math.min(limit, price) : Math.max(limit, price)
    if (!(price > 0)) return
    const rate = fee + (dir < 0 ? s.tax / 100 : 0)
    let qty = closing ? Math.min(amount, Math.abs(p.qty)) : amount / (price * (1 + rate))
    if (s.integer && closing) qty = Math.ceil(qty)
    if (s.participation) qty = Math.min(qty, (b.volume * s.participation) / 100 - p.filled)
    if (s.depth) qty = Math.min(qty, s.depth)
    if (s.integer) qty = Math.floor(qty)
    if (qty <= 0) return
    const fees = qty * price * rate
    const f: Execution = {
      code: p.code,
      time: b.time,
      side: dir > 0 ? 'buy' : 'sell',
      price,
      qty,
      fees,
      reason: reason || (closing ? '조건 청산' : p.qty ? '추가 진입' : '진입'),
    }
    const size = Math.abs(p.qty)
    if (closing) {
      f.pnl = qty * ((price - p.avg) * Math.sign(p.qty) - p.basis) - fees
      f.days = ((atClose ? (b.endTime ?? b.time) : b.time) - p.opened) / dayMs
      if (qty === size) {
        p.age = p.entries = p.best = 0
        p.risk = ''
      }
    } else {
      if (!size) {
        p.opened = b.time
        p.best = price
      }
      p.avg = (size * p.avg + qty * price) / (size + qty)
      p.basis = (size * p.basis + fees) / (size + qty)
      p.entries++
    }
    p.filled += qty
    p.qty += dir * qty
    cash -= dir * qty * price + fees
    fills.push(f)
  }
  while (true) {
    let t = Infinity
    for (const p of book) t = Math.min(t, p.bars[p.index]?.time ?? Infinity)
    if (t > end || !Number.isFinite(t)) break
    const due = book.filter((p) => p.bars[p.index]?.time === t)
    const cost =
      ((((Math.max(0, -cash) + book.reduce((a, p) => a + Math.max(0, -p.qty * p.mark), 0)) *
        s.finance) /
        100) *
        (t - priorTime)) /
      dayMs /
      365
    cash -= cost
    financing += cost
    priorTime = t
    const entries: { p: Position; b: Bar; dir: number }[] = []
    const exits: Position[] = []
    for (const p of due) {
      const b = p.bars[p.index]!
      p.filled = 0
      const d = p.dividends?.get(t) ?? 0
      cash += p.qty * d
      dividends += p.qty * d
      p.income += p.benchmark * d
      if (!p.benchmark) p.benchmark = s.capital / book.length / (b.open * (1 + fee))
      p.mark = b.open
      const buy = !!p.buy[p.index - 1],
        sell = !!p.sell[p.index - 1]
      const dir = buy === sell ? 0 : buy ? 1 : -1
      if (ruined) continue
      if (p.qty && (p.risk || dir * p.qty < 0)) {
        exits.push(p)
      } else if (dir && (dir > 0 || s.short) && p.entries < s.entries) entries.push({ p, b, dir })
    }
    // 장중 지정가 체결 여부나 당일 거래량이 시가의 주문 한도에 영향을 줄 수 없다.
    const initialNet = equity()
    const initialRoom = initialNet * s.leverage - gross()
    for (const p of exits)
      execute(p, p.bars[p.index]!, {
        dir: -Math.sign(p.qty),
        amount: Math.abs(p.qty) * (p.risk ? 1 : s.exit / 100),
        reason: p.risk,
        closing: true,
      })
    // 동일한 시각에 진입하는 종목끼리 남은 한도를 균등 배분한다.
    const net = s.limit || s.participation ? initialNet : equity()
    const room = net * s.leverage - gross()
    const available = s.limit || s.participation ? initialRoom : room
    const budget = Math.max(
      0,
      Math.min(((net * s.weight) / 100) * s.leverage, available / Math.max(1, entries.length)),
    )
    for (const { p, b, dir } of entries)
      execute(p, b, { dir, amount: budget, reason: '', closing: false })
    let valuation = t
    for (const p of due) {
      const b = p.bars[p.index]!
      valuation = Math.max(valuation, b.endTime ?? t)
      p.mark = b.close
      if (p.qty && !ruined) {
        p.age++
        const sign = Math.sign(p.qty)
        p.best = sign > 0 ? Math.max(p.best, b.close) : Math.min(p.best, b.close)
        if (!p.risk) p.risk = exitReason(p, b.close)
        if (s.liquidate && t === end)
          execute(p, b, {
            dir: -sign,
            amount: Math.abs(p.qty),
            reason: '종료 청산',
            closing: true,
            atClose: true,
          })
      }
      p.index++
    }
    times.push(valuation)
    const amount = equity()
    if (!Number.isFinite(amount))
      throw Error('계산 범위를 초과했습니다. 자금과 레버리지를 확인하세요.')
    if (amount <= 0) {
      ruined = true
      cash = 0
      for (const p of book) p.qty = 0
    }
    curve.push(Math.max(0, amount))
    hold.push(
      book.reduce(
        (a, p) => a + (p.benchmark ? p.benchmark * p.mark + p.income : s.capital / book.length),
        0,
      ),
    )
  }
  if (!times.length) throw Error('선택 기간에 거래 가능한 봉이 없습니다.')
  return {
    start,
    periods,
    times,
    curve,
    hold,
    fills,
    stats: summarize(times, curve, fills, periods, start),
    benchmark: summarize(times, hold, [], periods, start),
    dividends,
    financing,
    ruined,
    positions: book
      .filter((p) => p.qty)
      .map((p) => ({ code: p.code, qty: p.qty, avg: p.avg, mark: p.mark })),
  }
}
export type Simulation = ReturnType<typeof simulate>
