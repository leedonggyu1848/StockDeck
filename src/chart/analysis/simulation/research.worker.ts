import {
  api,
  fetchCapitalRanks,
  message,
  post,
  type Annual,
  type Quarter,
  type StockFlow,
  type Cached,
} from '../../../market/api.ts'
import { findListing } from '../../../market/catalog.ts'
import {
  aggregate,
  dayMs,
  isIntraday,
  tradingDay,
  usesToss,
  type Bar,
} from '../../../market/series.ts'
import { quarterReports, dailyHistory, marketBars } from '../../../market/history.ts'
import { getBars } from '../../../market/mock.ts'
import { history, indicatorFlowKinds } from '../../../company/indicators.ts'
import { fetchFlows } from '../../../market/flowHistory.ts'
import {
  tokens,
  dailyWarmup,
  market,
  flows,
  grid,
  optimize,
  requested,
  type Job,
  type Output,
  type ResearchMessage,
} from './research.ts'
import { simulate, prepare, type Asset } from './simulate.ts'
import { day } from '../../../market/format.ts'

type BatchRow = { code: string; bars: Bar[] } | { code: string; error: string }
const batchSize = 12

function send(message: ResearchMessage) {
  self.postMessage(message)
}

async function run(job: Job): Promise<Output> {
  const { code, interval, pricing, bars, selection, range, task } = job
  const start = bars[range[0]]!.time,
    end = bars[range[1]]!.time
  const plans = task === '최적화' ? grid(job.plans[0]!, job.parameters) : job.plans
  const plan = plans[0]!
  const used = requested(plans, interval)
  const warnings: string[] = []
  if (selection) await post('backtest/verify', selection)
  const dividends = new Map<string, Map<number, number>>()
  if (job.dividends.trim()) {
    if (interval === '주' || interval === '월')
      throw Error('배당락일은 일봉이나 분봉에서 입력하세요.')
    if (pricing.adjusted) throw Error('배당금 중복 반영을 피하려면 원주가를 선택하세요.')
    for (const line of job.dividends.trim().split(/\n/)) {
      const [symbol, date, value] = line.trim().split(/[,\s]+/)
      const t = Date.parse(date ?? '')
      if (
        !symbol ||
        !job.codes.includes(symbol) ||
        !Number.isFinite(t) ||
        !Number.isFinite(Number(value)) ||
        Number(value) < 0
      )
        throw Error('배당 입력을 확인하세요. 예시 005930 2025-03-28 360')
      if (!dividends.has(symbol)) dividends.set(symbol, new Map())
      dividends.get(symbol)!.set(t, Number(value))
    }
  }
  const batch = new Map<string, BatchRow>()
  async function loadBatch(i: number) {
    if (!selection || isIntraday(interval) || !usesToss(interval, pricing)) return
    batch.clear()
    const codes = job.codes.slice(i, i + batchSize).filter((s) => s !== code)
    if (!codes.length) return
    const daily = interval === '일' && !dividends.size
    const warmup = daily ? dailyWarmup(plan) : null
    const latest = daily ? tradingDay(end) : selection.bounds.latest
    send({
      progress:
        i +
        1 +
        '–' +
        Math.min(i + batchSize, job.codes.length) +
        ' / ' +
        job.codes.length +
        ' · 일봉 조회 · ' +
        (warmup === null ? '전체 선행 이력' : '선행 ' + warmup + '봉'),
    })
    try {
      const rows = await post<BatchRow[]>(
        'series/daily',
        { codes, adjusted: pricing.adjusted, from: tradingDay(start), latest, warmup },
        AbortSignal.timeout(600_000),
      )
      for (const row of rows) batch.set(row.code, row)
    } catch (error) {
      for (const symbol of codes) batch.set(symbol, { code: symbol, error: message(error) })
    }
  }

  async function asset(symbol: string): Promise<Asset> {
    const path = 'stocks/' + symbol + '/'
    const sample = !selection ? findListing(symbol) : null
    const extra: Asset['extra'] = new Map()
    const krx = async () => {
      const { oldest, latest } = job.bounds!
      const rows = await api<Bar[]>(path + 'candles?oldest=' + oldest + '&latest=' + latest)
      return rows.map((r) => ({ ...r, endTime: r.time }))
    }
    let series: readonly Bar[] = bars
    let daily: readonly Bar[] | undefined
    if (symbol !== code) {
      if (sample) series = marketBars(sample, interval, pricing)
      else if (selection && usesToss(interval, pricing) && !isIntraday(interval)) {
        const row = batch.get(symbol)
        if (!row) throw Error('일봉 응답에 종목이 없어요.')
        if ('error' in row) throw Error(row.error)
        const raw = row.bars.map((b) => ({ ...b, endTime: b.time }))
        series = interval === '일' ? raw : aggregate(raw, interval)
      } else if (selection && isIntraday(interval)) {
        const { oldest, latest } = selection.bounds
        const raw: Bar[] = []
        for (let a = oldest; a <= latest;) {
          const last = Math.min(latest, a + 6 * dayMs)
          const page = await api<Bar[]>(
            'series/' +
              symbol +
              '?minute=true&adjusted=' +
              pricing.adjusted +
              '&oldest=' +
              a +
              '&latest=' +
              last,
          )
          for (const b of page) raw.push({ ...b, endTime: b.time })
          a = last + dayMs
        }
        series = aggregate(raw, interval)
      } else {
        daily = await krx()
        series = aggregate(daily, interval)
      }
    }
    if (!series.some((b) => b.time >= start && b.time <= end)) throw Error('구간 내 시세 없음')
    if (used.size) {
      if (!sample && selection && !usesToss(interval, pricing) && interval === '일') daily = series
      let annual: Annual[] = [],
        quarters: Quarter[] = [],
        ttm: Quarter[] | undefined,
        records: StockFlow[] = []
      let ranks: Map<number, number> | undefined
      if (sample) {
        const shares = (sample.capitalization * 1e8) / sample.price
        daily = getBars(sample).map((b) => ({
          ...b,
          cap: b.close * shares,
          shares,
          amount: b.volume * b.close,
        }))
        const demo = quarterReports(sample).map((r) => ({
          ...r,
          receipt: '',
          consolidated: true,
          net: (r.eps * shares) / 1e8,
        }))
        ttm = demo
        annual = demo.filter((r) => r.quarter === 4)
        records = dailyHistory(sample)
      } else {
        daily ??= await krx()
        const report = async <T>(name: string) => {
          const data = await api<Cached<T[]>>(path + name)
          if (data.warning) warnings.push(symbol + ' ' + data.warning)
          return data.data
        }
        if ([...used].some((k) => !market.has(k) && !flows.has(k))) {
          annual = await report<Annual>('financials')
          if (
            job.basis !== '연간' &&
            [...used].some((k) =>
              [
                'sales',
                'profit',
                'net',
                'margin',
                'netMargin',
                'salesGrowth',
                'profitGrowth',
              ].includes(k),
            )
          )
            quarters = await report<Quarter>('quarters')
        }
        if (used.has('rank')) ranks = new Map(await fetchCapitalRanks(symbol, job.bounds!))
        const kinds = indicatorFlowKinds(used)
        if (kinds) {
          const flow = await fetchFlows(symbol, job.bounds!, kinds)
          records = flow.records
          warnings.push(...flow.warnings.map((w) => symbol + ' ' + w))
        }
      }
      const rows = history({
        bars: daily,
        annual,
        quarters,
        flows: records,
        basis: job.basis,
        demoTTM: ttm,
        ranks,
      })
      let j = -1
      const aligned = series.map((b) => {
        const cutoff = tradingDay(b.endTime ?? b.time) - (isIntraday(interval) ? dayMs : 0)
        while (rows[j + 1] && rows[j + 1]!.time <= cutoff) j++
        return isIntraday(interval) || rows[j]?.time === cutoff ? rows[j] : undefined
      })
      for (const [token, key] of tokens) {
        if (!used.has(key)) continue
        const v = aligned.map((r) => r?.values[key] ?? null)
        if (!v.some((x, i) => x != null && series[i]!.time <= end))
          throw Error(token + ' 자료 없음')
        if (v.some((x, i) => x == null && series[i]!.time >= start && series[i]!.time <= end))
          warnings.push(symbol + ' ' + token + ' 일부 기간 자료 없음')
        extra.set(token, v)
      }
    }
    const events = new Map<number, number>()
    for (const [date, value] of dividends.get(symbol) ?? []) {
      const bar = series.find(
        (b) => tradingDay(b.time) <= date && date <= tradingDay(b.endTime ?? b.time),
      )
      if (!bar) throw Error(day(date) + ' 배당 기준 봉 없음')
      events.set(bar.time, (events.get(bar.time) ?? 0) + value)
    }
    return { code: symbol, bars: series, extra, dividends: events, interval }
  }
  const rows: Output['rows'] = []
  if (task === '일괄 검사' || task === '포트폴리오') {
    const assets: Asset[] = []
    for (const [i, symbol] of job.codes.entries()) {
      if (i % batchSize === 0) await loadBatch(i)
      if (i % 10 === 0 || selection)
        send({ progress: i + 1 + ' / ' + job.codes.length + ' · ' + symbol })
      try {
        const a = await asset(symbol)
        if (task === '포트폴리오') assets.push(prepare(a, plan, start, end))
        else
          rows.push({ label: symbol, code: symbol, stats: simulate([a], start, end, plan).stats })
      } catch (e) {
        if (task === '포트폴리오' && message(e) !== '구간 내 시세 없음')
          throw Error(symbol + ' ' + message(e))
        warnings.push(symbol + ' ' + message(e))
      }
    }
    if (task === '일괄 검사')
      return {
        rows: rows.sort((a, b) => b.stats.profit - a.stats.profit),
        warnings,
        title: '종목별 독립 실행 · ' + rows.length + '종목',
      }
    return {
      rows,
      warnings,
      title: '공동 자금 · ' + assets.length + '종목',
      result: simulate(assets, start, end, plan),
    }
  }
  const a = await asset(code)
  if (task === '최적화') return { ...optimize(a, range, plans, job.train), warnings }
  if (task === '전략 비교') {
    for (const p of plans)
      rows.push({ label: p.name, plan: p, stats: simulate([a], start, end, p).stats })
    return { rows, warnings, title: '동일 구간 전략 비교' }
  }
  return { result: simulate([a], start, end, plan), title: '단일 종목', warnings, rows }
}
self.onmessage = async (e: MessageEvent<Job>) => {
  try {
    send({ output: await run(e.data) })
  } catch (error) {
    send({ error: message(error) })
  }
}
