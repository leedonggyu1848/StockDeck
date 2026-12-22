import { isRecord } from '../validation.ts'
import type { Query } from './protocol.ts'
import type { Source } from './review.ts'

export type Evidence = { ref: number; query: Query; data: unknown }
export type Unit = '원' | '억 원' | '주' | '%' | '%p' | '배' | '회' | ''
type Scope = {
  code?: string
  name?: string
  date?: string
  asOf?: string
  from?: string
  interval?: string
  year?: number
  quarter?: number
  span?: number
  flowWindow?: number
  benchmark?: string
  params?: string
  strategy?: string
  historical?: boolean
}
export type Fact = Scope & { ref: number; metric: string; unit: Unit; value: number }
type Add = (metric: string, value: unknown, unit: Unit, scope?: Scope) => void
type Row = Record<string, unknown>
const fmt = new Intl.NumberFormat('ko-KR', { maximumFractionDigits: 5 })
export function amount(fact: Fact) {
  return fmt.format(fact.value) + fact.unit
}
function text(value: unknown) {
  return typeof value === 'string' ? value : undefined
}
function number(value: unknown) {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined
}
function list(value: unknown): unknown[] {
  return Array.isArray(value) ? value : []
}
function records(value: unknown) {
  return list(value).filter(isRecord)
}

function quote(row: Row, add: Add) {
  const scope = { code: text(row.code), name: text(row.name), date: text(row.date) }
  add('종가', row.close, '원', scope)
  add('등락률', row.changePct, '%', scope)
  add('거래량', row.volume, '주', scope)
  add('전일 종가', row.previous, '원', scope)
  add('시가총액', row.capEok, '억 원', scope)
  add('거래대금', row.amountEok, '억 원', scope)
}

function financials(rows: Row[], yoy: unknown, add: Add) {
  for (const [i, row] of rows.entries()) {
    const scope = {
      year: number(row.year),
      quarter: number(row.quarter),
      date: text(row.date),
      historical: i > 0,
    }
    add('매출', row.sales, '억 원', scope)
    add('영업이익', row.profit, '억 원', scope)
    add('순이익', row.net, '억 원', scope)
    add('영업이익률', row.margin, '%', scope)
    add('ROE', row.roe, '%', scope)
    add('EPS', row.eps, '원', scope)
    add('BPS', row.bps, '원', scope)
    if (i === 0 && isRecord(yoy)) {
      for (const [key, label] of [
        ['sales', '매출'],
        ['profit', '영업이익'],
        ['net', '순이익'],
      ] as const) {
        const change = yoy[key]
        if (isRecord(change)) add(label + ' 증가율', change.growthPct, '%', scope)
      }
      add('영업이익률 변화', yoy.marginDeltaPp, '%p', scope)
    }
  }
}

function valuations(rows: Row[], add: Add) {
  for (const [i, row] of rows.entries()) {
    const scope = {
      date: text(row.date),
      year: number(row.year),
      historical: i !== rows.length - 1,
    }
    add('PER', row.per, '배', scope)
    add('PBR', row.pbr, '배', scope)
    add('PSR', row.psr, '배', scope)
    add('ROE', row.roe, '%', scope)
    add('EPS', row.eps, '원', scope)
    add('BPS', row.bps, '원', scope)
    add('배당수익률', row.yieldD, '%', scope)
    add('주당배당금', row.dividend, '원', scope)
    add('종가', row.price, '원', scope)
    add('시가총액', row.cap, '억 원', scope)
  }
}

const investors = [
  ['foreign', '외국인'],
  ['institute', '기관'],
  ['retail', '개인'],
] as const
function flows(result: Row, rows: Row[], add: Add) {
  const unit = result.unit === '순매수 주' ? '주' : '억 원'
  function record(row: Row, scope: Scope) {
    const coverage = { ...scope, flowWindow: rows.length }
    for (const [key, label] of investors) add(label, row[key], unit, coverage)
  }
  if (isRecord(result.totals))
    record(result.totals, { date: text(result.totals.through), span: number(result.totals.count) })
  for (const row of rows) {
    const scope = { date: text(row.date), span: 1, historical: row !== rows[0] }
    record(row, scope)
    add('공매도 비중', row.shortRatio, '%', scope)
    add('외국인 보유율', row.foreignRate, '%', scope)
  }
}

function indicators(result: Row, add: Add) {
  for (const study of records(result.indicators)) {
    const params = list(study.periods)
    const points = records(study.recent)
    const point = (values: unknown, scope: Scope) => {
      const lines = list(values)
      switch (study.key) {
        case 'ma':
        case 'sma':
        case 'ema':
          for (const [i, period] of params.entries())
            add((study.key === 'ema' ? 'EMA' : 'MA') + period, lines[i], '원', scope)
          break
        case 'rsi':
          add('RSI', lines[0], '', { ...scope, params: params.join(',') })
          break
        case 'macd':
          for (const [i, metric] of ['MACD', '시그널', '히스토그램'].entries())
            add(metric, lines[i], '원', { ...scope, params: params.join(',') })
          break
      }
    }
    point(study.values, { date: text(result.through) })
    for (const prev of points.slice(0, -1))
      point(prev.values, { date: text(prev.date), historical: true })
  }
}

function chart(result: Row, add: Add) {
  const latest = { date: text(result.through) }
  const metrics = result.metrics
  if (isRecord(metrics)) {
    add('종가', metrics.close, '원', latest)
    add('거래량', metrics.volume, '주', latest)
    add('거래량 배수', metrics.volumeRatio, '배', latest)
    add('직전 20봉 평균 거래량', metrics.prior20MeanVolume, '주', latest)
    for (const row of records(metrics.returns)) {
      add(row.bars + '봉 수익률', row.returnPct, '%', { ...latest, from: text(row.from) })
      if (row.bars === 1 && result.interval === '일') {
        add('등락률', row.returnPct, '%', latest)
        add('전일 종가', row.baseClose, '원', latest)
      }
    }
  }
  indicators(result, add)
  if (isRecord(metrics)) {
    for (const row of records(metrics.returns))
      for (const other of records(row.comparisons)) {
        const benchmark = text(other.name)
        if (!benchmark) continue
        const group = /KOSPI|KOSDAQ/.test(benchmark) ? '시장' : '업종'
        const scope = { ...latest, from: text(row.from), span: number(row.bars), benchmark }
        add(group + ' 수익률', other.returnPct, '%', scope)
        add(group + ' 초과수익률', other.excessPp, '%p', scope)
      }
  }
  if (isRecord(result.stats)) {
    const stats = result.stats
    add('구간 고가', stats.high, '원')
    add('구간 저가', stats.low, '원')
    add('구간 수익률', stats.profit, '%')
    add('평균 거래량', stats.volume, '주')
    add('최대 낙폭', stats.mdd, '%')
  }
  for (const pivot of records(result.pivots)) {
    if (pivot.kind === '지지' || pivot.kind === '저항')
      add(pivot.kind, pivot.price, '원', { date: text(pivot.date) })
  }
  // Synthetic candles are not observations of traded prices.
  if (result.displayStats) return
  for (const row of list(result.rows)) {
    if (!Array.isArray(row)) continue
    const scope = { date: text(row[0]), historical: row[0] !== result.to }
    for (const [i, label] of ['시가', '고가', '저가', '종가', '거래량'].entries())
      add(label, row[i + 1], i === 4 ? '주' : '원', scope)
  }
}

function collect(kind: Query['kind'], result: Row, rows: Row[], add: Add) {
  switch (kind) {
    case 'filings':
    case 'help':
    case 'orderbook':
    case 'profile':
    case 'search':
    case 'status':
    case 'studies':
    case 'workspace':
      return
    case 'quote':
      quote(result, add)
      break
    case 'ranking':
      for (const row of rows) quote(row, add)
      break
    case 'price':
      if (isRecord(result.data) && Number(result.data.lastPrice) > 0)
        add('현재가', Number(result.data.lastPrice), '원', { date: text(result.data.timestamp) })
      break
    case 'financials':
    case 'quarters':
      financials(rows, result.yoy, add)
      break
    case 'valuation':
      valuations(rows, add)
      break
    case 'flows':
      flows(result, rows, add)
      break
    case 'chart':
    case 'candles':
      chart(result, add)
      break
    case 'backtest':
      for (const item of records(result.results)) {
        const scope = { strategy: text(item.name) }
        add('전략 수익률', item.profit, '%', scope)
        add('최대 낙폭', item.mdd, '%', scope)
        add('체결 수', item.fills, '회', scope)
        add('보유 수익률', item.holdProfit, '%', scope)
      }
      break
  }
}

function snapshotValues(kind: Query['kind'], facts: Fact[], flowPeriod: boolean) {
  const values: string[] = []
  const visible = new Set<string>()
  for (const fact of facts) {
    if (fact.historical || fact.benchmark || visible.size >= 18) continue
    if (fact.flowWindow && fact.span !== fact.flowWindow) continue
    if (
      (kind === 'chart' || kind === 'candles') &&
      [
        '1봉 수익률',
        '전일 종가',
        '직전 20봉 평균 거래량',
        '평균 거래량',
        '구간 고가',
        '구간 저가',
        '최대 낙폭',
      ].includes(fact.metric)
    )
      continue
    const label =
      (kind === 'ranking' ? fact.name + ' ' : '') +
      (fact.strategy ? fact.strategy + ' ' : '') +
      (flowPeriod && !fact.flowWindow && fact.date ? fact.date + ' ' : '') +
      fact.metric +
      (flowPeriod && fact.flowWindow ? ' 합계' : '') +
      (fact.params && ['RSI', 'MACD'].includes(fact.metric) ? '(' + fact.params + ')' : '')
    if (visible.has(label) && fact.metric !== '지지' && fact.metric !== '저항') continue
    visible.add(label)
    values.push(
      (
        label +
        ' ' +
        amount(fact) +
        (fact.date && ['지지', '저항'].includes(fact.metric) ? ' (' + fact.date + ')' : '')
      ).slice(0, 86),
    )
  }
  return values
}

// Extract only known fields from this turn. Numeric codes, dates and unrelated
// values should never count as support for a claim just because they are equal.
export function extractEvidence({ ref, query, data }: Evidence) {
  const envelope = isRecord(data) ? data : {}
  const result = isRecord(envelope.result) ? envelope.result : envelope
  const rows = records(result.rows)
  const code = text(envelope.code)
  const facts: Fact[] = []
  const available =
    !envelope.error &&
    (!Array.isArray(result.rows) || result.rows.length > 0) &&
    (!Array.isArray(data) || data.length > 0)
  if (available)
    collect(query.kind, result, rows, (metric, value, unit, scope) => {
      if (typeof value === 'number' && Number.isFinite(value))
        facts.push({
          ref,
          metric,
          value,
          unit,
          code,
          name: text(envelope.name),
          interval: text(result.interval),
          asOf: text(result.through),
          ...scope,
        })
    })
  const lines = new Set<string>()
  for (const row of rows.slice(0, 4)) {
    if (query.kind === 'filings' && typeof row.title === 'string')
      lines.add((row.date + ' · ' + row.title).slice(0, 180))
  }
  const first = rows[0]
  if (typeof first?.year === 'number' && (query.kind === 'financials' || query.kind === 'quarters'))
    lines.add(
      first.year +
        '년 ' +
        (typeof first.quarter === 'number' ? first.quarter + '분기' : '연간') +
        ' · ' +
        first.date +
        ' 공개',
    )
  if (query.kind === 'valuation' && rows.at(-1)?.year)
    lines.add(rows.at(-1)!.year + '년 연간 실적 기준')
  if (typeof result.execution === 'string') lines.add(result.execution.slice(0, 180))
  // A daily reading can support a dated claim, but never fill a missing period total.
  const flowPeriod = query.kind === 'flows' && rows.length > 1
  if (flowPeriod && isRecord(result.totals)) {
    for (const [key, label] of investors)
      if (result.totals[key] == null) lines.add(label + ' 합계 확인 불가 · 일부 값 누락')
  }
  const values = snapshotValues(query.kind, facts, flowPeriod)
  for (let i = 0; i < values.length; i += 2) lines.add(values.slice(i, i + 2).join(' · '))
  const source: Source = { ref, code, available, lines: [...lines].slice(0, 10) }
  const receipt = text(first?.receipt)
  if (receipt && /^\d{14}$/.test(receipt) && result.source === 'OpenDART') source.receipt = receipt
  return { source, facts }
}
