import { isChatStudy } from '../chart/studies/availability.ts'
import { definitions, type ChartState } from '../chart/model.ts'
import { history, sampleHistory } from '../company/indicators.ts'
import { sections } from '../company/model.ts'
import { api, type Cached, type Status } from '../market/api.ts'
import {
  findListing,
  listings,
  searchStocks,
  sampleDetails,
  type Listing,
} from '../market/catalog.ts'
import { reports } from '../market/company.ts'
import {
  currentPeriod,
  getBars,
  hasToss,
  recentFilingStart,
  resources,
  today,
} from '../market/data.ts'
import { listedChange, marketOverview, rankingKeys } from '../market/rankings.ts'
import { dailyHistory, quarterReports } from '../market/history.ts'
import { isRecord, oneOf } from '../validation.ts'
import { sampleEnd } from '../market/mock.ts'
import { dayMs, tradingDay } from '../market/series.ts'
import { earningsComparison, flowTotals } from './businessMetrics.ts'
import { groups, type TabId } from '../workspace/layout.ts'
import type { Workspace } from '../workspace/state.ts'
import { candleData, chartSummary, parseStamp, readResource, stamp } from './chartData.ts'
import type { ChatRequest, Query } from './protocol.ts'

export const queryNames: Record<Query['kind'], string> = {
  help: '기능 안내',
  status: '자료 기준일과 수집 상태',
  workspace: '열린 창',
  studies: '지표 목록',
  search: '종목 검색',
  quote: '일봉 시세',
  ranking: '시장 순위',
  valuation: '가치평가 지표',
  price: '최근 체결',
  orderbook: '호가',
  chart: '차트 구간',
  candles: '시세 이력',
  financials: '연간 재무',
  quarters: '분기 실적',
  profile: '기업 개요',
  filings: '공시',
  flows: '수급',
  backtest: '전략 비교',
}

const globalQueries = [
  'help',
  'status',
  'studies',
  'workspace',
  'ranking',
  'search',
] as const satisfies readonly Query['kind'][]
type StockQuery = Query & { kind: Exclude<Query['kind'], (typeof globalQueries)[number]> }

function sourcePeriod(result: Record<string, unknown>) {
  if (typeof result.through === 'string') {
    const range =
      typeof result.from === 'string' && result.from !== result.through ? result.from + ' ~ ' : ''
    return range + result.through
  }
  if (isRecord(result.data) && typeof result.data.timestamp === 'string') {
    const time = Date.parse(result.data.timestamp)
    if (Number.isFinite(time)) return stamp(time, '1분')
  }
  if (Array.isArray(result.rows)) {
    const dates = result.rows
      .filter(isRecord)
      .map((r) => r.date)
      .filter((d) => typeof d === 'string')
      .sort()
    if (dates.length) return dates[0] === dates.at(-1) ? dates[0] : dates[0] + ' ~ ' + dates.at(-1)
  }
  const when =
    result.date ?? result.latest ?? (isRecord(result.screen) ? result.screen.through : null)
  return typeof when === 'string' ? when : null
}

export function sourceLabel(q: Query, data: unknown, selected: Listing) {
  const result = isRecord(data) ? (isRecord(data.result) ? data.result : data) : null
  const title = isRecord(data) && typeof data.name === 'string' ? data.name : q.subject.trim()
  const global = oneOf(q.kind, globalQueries)
  const label = [title || (global ? '' : selected.name), queryNames[q.kind]]
  if (isRecord(data) && typeof data.error === 'string') {
    if (q.interval) label.push(q.interval + '봉')
    if (q.count) label.push(q.count + '건 요청')
    if (q.until) label.push(q.until + ' 기준')
    label.push('조회 실패')
  } else if (result) {
    if (typeof result.venue === 'string' && result.venue !== '예시 데이터') label.push(result.venue)
    if (typeof result.source === 'string') label.push(result.source)
    if (typeof result.interval === 'string')
      label.push(result.interval + '봉 ' + result.count + '개')
    const when = sourcePeriod(result)
    if (when) label.push((q.kind === 'financials' || q.kind === 'quarters' ? '공개일 ' : '') + when)
    else if (q.until) label.push(q.until + ' 기준')
    if (Array.isArray(result.rows) && result.rows.length && !result.interval)
      label.push(
        result.rows.length + (q.kind === 'flows' || q.kind === 'valuation' ? '거래일' : '건'),
      )
    if (q.kind === 'flows' && typeof result.unit === 'string') label.push(result.unit)

    if (typeof result.sync === 'string') label.push(result.sync)
    if (Array.isArray(result.rows) && !result.rows.length) label.push('자료 없음')
    if (result.warning || (Array.isArray(result.warnings) && result.warnings.length))
      label.push('일부 자료 주의')
  }
  return label.filter(Boolean).join(' · ')
}

async function freshness(stock: Listing, signal: AbortSignal) {
  if (!stock.quote) {
    const bars = getBars(stock)
    return { mode: 'demo', source: '예시 데이터', latest: stamp(sampleEnd), sessions: bars.length }
  }
  const state = await api<Status>('status', { signal })
  const { oldest, latest } = currentPeriod()
  return {
    mode: 'live',
    source: 'KRX 일봉',
    checked: stamp(Date.now(), '1분'),
    screen: { from: stamp(oldest), through: stamp(latest) },
    database: {
      from: state.oldest === null ? null : stamp(state.oldest),
      through: state.latest === null ? null : stamp(state.latest),
      sessions: state.sessions,
    },
    refreshNeeded: state.oldest !== oldest || state.latest !== latest,
    sync: state.sync.running
      ? '수집 중'
      : state.sync.error
        ? '오류로 중단'
        : state.sync.stopped
          ? '수집 중지'
          : '대기',
    dartConfigured: state.dartConfigured,
    tossConfigured: state.tossConfigured,
  }
}

export function chartTabs(workspace: Workspace, preferred?: TabId, staged: readonly TabId[] = []) {
  const panes = groups(workspace.layout)
  const active = panes.map((g) => g.active)
  const tabs = panes.flatMap((g) => g.tabs)
  const ids = new Set([...staged, preferred, workspace.current, ...active, ...tabs])
  return [...ids].flatMap((id) => {
    const panel = id && workspace.panels[id]
    return panel?.kind === 'chart' && id ? [{ id, chart: panel }] : []
  })
}

export const maxChatCharts = 8
export function chatCharts(workspace: Workspace, preferred?: TabId, selection?: readonly TabId[]) {
  const options = chartTabs(workspace, preferred)
  const selected = (selection ? options.filter(({ id }) => selection.includes(id)) : options).slice(
    0,
    maxChatCharts,
  )
  return { options, selected }
}

function resolveStock(subject: string, selected: Listing) {
  if (!subject) return selected
  const known = findListing(subject)
  if (known) return known
  const matches = searchStocks(subject)
  const exact = matches.find((s) => s.name === subject)
  if (exact) return exact
  if (matches.length === 1) return matches[0]!
  throw Error('종목이 모호하거나 없어요. search에서 코드를 확인하세요.')
}

function quote(s: Listing) {
  return {
    code: s.code,
    name: s.name,
    market: s.market,
    date: stamp(s.quote?.time ?? sampleEnd),
    close: s.price,
    previous: s.previous,
    changePct: listedChange(s),
    capEok: s.capitalization,
    volume: s.quote?.volume ?? getBars(s).at(-1)?.volume,
    amountEok: s.quote && s.quote.amount / 1e8,
    archived: !!s.archived,
    source: s.quote ? 'KRX 일봉' : '예시 데이터',
  }
}

function ranking(subject: string, q: Query) {
  const input = subject.toUpperCase().replace('코스피', 'KOSPI').replace('코스닥', 'KOSDAQ')
  const market = input.match(/^(KOSPI|KOSDAQ)/)?.[0]
  const key = input.slice(market?.length ?? 0).trim() || '시가총액'
  if (!oneOf(key, rankingKeys) || q.until) throw Error('최신 순위만 조회해요. 예시 KOSPI 거래대금')
  const scope = market === 'KOSPI' || market === 'KOSDAQ' ? market : '전체'
  const ranked = marketOverview(listings, scope, key)
    .rows.slice(0, Math.min(q.count ?? 5, 20))
    .map(quote)
  if (!ranked.length) throw Error('해당 시장 순위 자료가 없어요.')
  return { market: market ?? '전체', by: key, source: ranked[0]!.source, rows: ranked }
}

async function valuation(s: Listing, q: Query, signal: AbortSignal) {
  const source = resources(s.code)
  const annual = s.quote ? await readResource(source.financials, signal) : null
  if (s.quote) await readResource(source.candles, signal)
  const through = q.until ? parseStamp(q.until) : Infinity
  const bars = getBars(s)
    .filter((b) => b.time <= through)
    .slice(-Math.min(q.count ?? 1, 20))
  if (!bars.length) throw Error('해당 날짜의 일봉이 없어요.')
  const points = annual
    ? history({ bars, annual: annual.data, basis: '연간' })
    : sampleHistory(s, bars, '연간')
  return {
    source: annual ? 'KRX 일봉과 OpenDART 연간 재무' : '예시 데이터',
    basis:
      '각 거래일에 공개된 연간 실적. 주가·주당 원, 시총 억 원, ROE·배당수익률 %, PER·PBR·PSR 배',
    warning: annual?.warning,
    rows: points.map(({ time, annual, values }) => {
      const { price, cap, per, pbr, psr, roe, eps, bps, dividend, yieldD } = values
      return {
        date: stamp(time),
        year: annual?.year,
        disclosed: annual && stamp(annual.time),
        price,
        cap,
        per,
        pbr,
        psr,
        roe,
        eps,
        bps,
        dividend,
        yieldD,
      }
    }),
  }
}

function rows<T extends { time: number }>(items: T[], q: Query, limit = 12) {
  const until = q.until ? parseStamp(q.until) : Infinity
  return items
    .filter((r) => r.time <= until)
    .sort((a, b) => b.time - a.time)
    .slice(0, Math.min(q.count ?? limit, limit))
    .map(({ time, ...row }) => ({ date: stamp(time), ...row }))
}

function dated<T extends { time: number }>(cached: Cached<T[]>, q: Query) {
  return { updated: cached.updated, warning: cached.warning, rows: rows(cached.data, q) }
}

// Use the most recent disclosure for each fiscal period, even when a
// correction to an older report was filed more recently.
function earningsData<
  T extends {
    time: number
    year: number
    quarter?: number
    sales: number | null
    profit: number | null
    margin: number | null
  },
>(items: T[], q: Query) {
  const ordered = rows(items, { ...q, count: null }, items.length)
    .sort((a, b) => b.year - a.year || (b.quarter ?? 0) - (a.quarter ?? 0))
    .filter(
      (row, i, list) => row.year !== list[i - 1]?.year || row.quarter !== list[i - 1]?.quarter,
    )
  return { rows: ordered.slice(0, Math.min(q.count ?? 12, 12)), yoy: earningsComparison(ordered) }
}

async function lookup(
  s: Listing,
  chart: ChartState | undefined,
  q: StockQuery,
  signal: AbortSignal,
) {
  const source = resources(s.code)
  const sample = !s.quote
  switch (q.kind) {
    case 'quote':
      return quote(s)
    case 'valuation':
      return valuation(s, q, signal)
    case 'chart':
    case 'backtest':
    case 'candles':
      return candleData(s, chart, q, signal)
    case 'price':
    case 'orderbook':
      if (sample || !hasToss) throw Error('토스증권 실시간 자료를 사용할 수 없어요.')
      return {
        source: '토스증권 통합',
        data: await api('stocks/' + s.code + '/' + q.kind, { signal }),
      }
    case 'profile': {
      if (sample)
        return {
          source: '예시 데이터',
          description: sampleDetails(s).description,
          sector: s.sector,
        }
      const { data, warning, updated } = await readResource(source.profile, signal)
      const { name, english, ceo, established, industryCode, fiscalMonth } = data
      return {
        source: 'OpenDART',
        name,
        english,
        ceo,
        established,
        industryCode,
        fiscalMonth,
        warning,
        updated,
      }
    }
    case 'filings': {
      if (sample) {
        const data = reports(s)
          .filter((r) => r.label === '공시')
          .map(({ date, ...r }) => ({ ...r, time: parseStamp(date.replaceAll('.', '-')) }))
        return { source: '예시 데이터', rows: rows(data, q) }
      }
      const through = q.until ? parseStamp(q.until) : Infinity
      const year = through < recentFilingStart ? Number(stamp(through).slice(0, 4)) : null
      if (year !== null && year < 1999) throw Error('공시는 1999년부터 조회할 수 있어요.')
      const data = await readResource(year === null ? source.filings : source.archive(year), signal)
      return { source: 'OpenDART', range: year ?? '최근 1년', ...dated(data, q) }
    }
    case 'flows': {
      if (sample) {
        const values = rows(dailyHistory(s), { ...q, count: q.count ?? 5 }, 20)
        return {
          source: '예시 데이터',
          unit: '순매수 억 원',
          rows: values,
          totals: flowTotals(values),
        }
      }
      if (!hasToss) throw Error('토스증권 수급 자료가 없어요.')
      const end = q.until ? Math.min(today, tradingDay(parseStamp(q.until))) : today
      const data = await readResource(
        end === today ? source.recentFlows : source.flowSource(end - 45 * dayMs, '', end),
        signal,
      )
      const values = rows(data.records, q, 20)
      return {
        source: '토스증권',
        range: stamp(end - 45 * dayMs) + ' ~ ' + stamp(end),
        unit: '순매수 주',
        warnings: data.warnings,
        rows: values,
        totals: flowTotals(values),
      }
    }
    case 'financials':
    case 'quarters': {
      const quarterly = q.kind === 'quarters'
      const cached = sample
        ? null
        : quarterly
          ? await readResource(source.quarters, signal)
          : await readResource(source.financials, signal)
      const data = cached
        ? earningsData([...cached.data], q)
        : earningsData(
            quarterReports(s)
              .filter((r) => quarterly || r.quarter === 4)
              .map(({ quarter, ...rest }) => (quarterly ? { ...rest, quarter } : rest)),
            q,
          )
      return {
        source: sample ? '예시 데이터' : 'OpenDART',
        updated: cached?.updated,
        warning: cached?.warning,
        unit: '매출·이익·자산 억원, 주당 원, 이익률·ROE %, date=공개일',
        ...data,
      }
    }
  }
  throw Error('등록되지 않은 자료예요.')
}

// Capture the turn's selected stock and workspace. Never send drafts, chat history, notes,
// saved layouts, credentials or arbitrary fields from the application state.
export function project(
  workspace: Workspace,
  stock: Listing,
  preferred?: TabId,
  selection?: readonly TabId[],
) {
  const { selected } = chatCharts(workspace, preferred, selection)
  const charts = selected.map((x) => x.chart)
  const mode = stock.quote ? 'live' : 'demo'
  const context: ChatRequest['context'] = {
    mode,
    code: stock.code,
    name: stock.name,
    charts: charts.map(chartSummary),
  }
  async function query(q: Query, signal: AbortSignal) {
    signal.throwIfAborted()
    const subject = q.subject.trim()
    if (!oneOf(q.kind, globalQueries)) {
      const s = resolveStock(subject, stock)
      const candidates = charts.filter((c) => c.stock.code === s.code)
      const chart = candidates.find((c) => c.interval === q.interval) ?? candidates[0]
      const result = await lookup(s, chart, { ...q, kind: q.kind }, signal)
      return { mode, code: s.code, name: s.name, kind: q.kind, result }
    }
    switch (q.kind) {
      case 'status':
        return freshness(stock, signal)
      case 'help':
        return {
          app: 'StockDeck 국내 주식 분석. 주문·계좌 조회 불가',
          sections,
          sources:
            mode === 'demo'
              ? ['예시 데이터']
              : ['KRX', 'OpenDART (키 또는 캐시 필요)', ...(hasToss ? ['토스증권'] : [])],
          queries: queryNames,
          features: [
            '+ 창 추가에서 탭을 열고 다른 창의 가장자리로 끌면 분할. 같은 색으로 연결해 종목·날짜 동기화. 레이아웃에서 작업공간 저장·불러오기.',
            mode === 'demo'
              ? '예시 차트는 수정주가가 기본. 차트 유형에서 수정 여부를 선택.'
              : hasToss
                ? '차트 유형에서 수정주가(기본)와 원주가를 선택. 두 기준 모두 토스 통합 시세 사용.'
                : '차트는 원주가 사용. 토스증권을 연결하면 수정주가와 분봉 제공.',
            '상단 종목 비교·보조지표와 왼쪽 도형 도구 사용. 차트 메뉴에서 조건 강조와 저장·불러오기.',
            '구간 분석 도구로 드래그하거나 차트 우클릭 후 통계·유사 패턴·CSV 사용. 상단 백테스트에서 빠른 계산 또는 전략 실험실. AI backtest는 RSI·이동평균 예시만 계산.',
            '회사정보의 지표 추이에서 날짜를 고정하고 비교·표·지표 편집 가능. 재무에서 연간·분기·최근 4분기 전환.',
            'AI 채팅 입력창 오른쪽 아래에서 모델과 추론 강도 선택. 답변의 동작을 눌러 실행하고 20초 안에 실행 취소. 바로 적용은 다음 요청 한 번만. 보고서로 열기·표 CSV·그래프 PNG와 대화 기록 검색 지원.',
          ],
          units: '종가·호가 원, 시가총액 억 원, 거래량 주, 한국 시간. 누락값 null',
        }
      case 'workspace':
        return {
          mode,
          theme: workspace.theme,
          panels: groups(workspace.layout)
            .slice(0, 12)
            .map((g) => {
              const p = workspace.panels[g.active]
              return p?.kind === 'company'
                ? { kind: p.kind, code: p.stock.code, section: p.section }
                : p?.kind === 'chart' && selected.some(({ id }) => id === g.active)
                  ? chartSummary(p)
                  : { kind: p?.kind }
            }),
        }
      case 'studies':
        return definitions
          .filter(
            (d) =>
              isChatStudy(d, { live: !!stock.quote, hasToss }) &&
              [d.name, d.key, d.category, d.symbol].some((v) =>
                v.toLowerCase().includes(subject.toLowerCase()),
              ),
          )
          .map((d) => [d.key, d.name, d.fields, d.defaults])
      case 'ranking':
        return { mode, ...ranking(subject, q) }
      case 'search':
        return searchStocks(subject)
          .slice(0, Math.min(q.count ?? 6, 12))
          .map(({ code, name, market }) => ({ code, name, market }))
    }
  }
  return { context, query }
}
