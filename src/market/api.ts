import type { Quote } from './catalog.ts'

export type Bounds = { oldest: number; latest: number }
export function fetchCapitalRanks(code: string, { oldest, latest }: Bounds) {
  return api<[number, number][]>(
    'stocks/' + code + '/capital-ranks?oldest=' + oldest + '&latest=' + latest,
  )
}
export type Status = {
  oldest: number | null
  latest: number | null
  sessions: number
  bytes: number
  dartConfigured: boolean
  tossConfigured: boolean
  sync: {
    days: number
    stopped: boolean
    running: boolean
    total: number
    completed: number
    date?: number | null
    error: string | null
  }
}

export type Catalog = { status: Status; listings: Quote[]; archive: Quote[] }
export type Cached<T> = { updated: number; warning: string | null; data: T }
export type Filing = { time: number; title: string; filer: string; receipt: string }
export type Profile = {
  name: string
  english: string
  ceo: string
  address: string
  industryCode: string
  established: string
  fiscalMonth: string
  homepage: string
  filingCount?: number | null
  filings: Filing[]
}
type Hours = { startTime: string; endTime: string }
export type MarketDay = {
  date: string
  integrated: {
    preMarket: Hours | null
    regularMarket: Hours | null
    afterMarket: Hours | null
  } | null
}
export type Calendar = {
  today: MarketDay
  previousBusinessDay: MarketDay
  nextBusinessDay: MarketDay
}
export type PriceLimits = {
  timestamp: string
  upperLimitPrice: string | null
  lowerLimitPrice: string | null
}
export type StockWarning = {
  warningType: string
  exchange: string | null
  startDate: string | null
  endDate: string | null
}

export type StockInfo = {
  englishName: string
  isinCode: string
  listDate: string | null
  isCommonShare: boolean
  securityType: string
  koreanMarketDetail: {
    nxtSupported: boolean
    krxTradingSuspended: boolean
    nxtTradingSuspended: boolean | null
    liquidationTrading: boolean | null
  } | null
}
export type FlowKind = 'investor' | 'program' | 'short' | 'credit' | 'lending'
export type StockFlow = {
  time: number
  foreign: number | null
  retail: number | null
  institute: number | null
  pension: number | null
  fund: number | null
  other: number | null
  program: number | null
  foreignRate: number | null
  foreignQuantity?: number | null
  shortRatio: number | null
  shortVolume: number | null
  shortAmount?: number | null
  shortAmountRatio?: number | null
  shortBalance?: number | null
  credit: number | null
  creditRate: number | null
  loan: number | null
  loanQuantity?: number | null
  stockLoan?: number | null
}
export type Deal = { buy: number | null; sell: number | null; net: number | null }
export type TradingDay = { time: number; updatedAt: string | null; groups: Record<string, Deal> }
export type Trading = { unit: 'SHARES' | 'KRW'; records: TradingDay[] }
export type RankedStock = { rank: number; symbol: string; amount: string; currency: 'KRW' }
export type InvestorRankings = Record<
  'foreigner' | 'institution' | 'individual',
  { rankedAt: string | null; netBuyRankings: RankedStock[]; netSellRankings: RankedStock[] }
>
export type FlowHistory = {
  records: StockFlow[]
  warnings: string[]
  failedKinds?: FlowKind[]
  investors: Trading
}

export type Earnings = {
  year: number
  time: number
  consolidated: boolean
  receipt: string
  sales: number | null
  profit: number | null
  net: number | null
  margin: number | null
}
export type Quarter = Earnings & { quarter: number }
export type Annual = Earnings & {
  // ROE와 BPS에 실제 사용된 자본과 순이익은 원 단위, shares는 주 단위다.
  equityBasis?: {
    parent: boolean
    current: number | null
    previous: number | null
    earnings: number | null
    shares: number | null
  }
  details?: Partial<
    Record<
      | 'assets'
      | 'equity'
      | 'liabilities'
      | 'cash'
      | 'inventory'
      | 'receivables'
      | 'currentRatio'
      | 'roa'
      | 'grossMargin'
      | 'operating'
      | 'investing'
      | 'financing'
      | 'buyback'
      | 'issued'
      | 'treasury'
      | 'retired'
      | 'netDebt'
      | 'coverage'
      | 'roic'
      | 'ebitda'
      | 'capex',
      number | null
    >
  > | null
  eps: number | null
  bps: number | null
  roe: number | null
  dividend: number | null
}

export function receiptUrl(id: string) {
  return 'https://dart.fss.or.kr/dsaf001/main.do?rcpNo=' + encodeURIComponent(id)
}

export function message(error: unknown) {
  return error instanceof Error ? error.message : '데이터를 가져오지 못했어요.'
}

export async function api<T>(path: string, options?: RequestInit): Promise<T> {
  let res: Response
  try {
    res = await fetch('/api/v1/' + path, {
      ...options,
      signal: options?.signal ?? AbortSignal.timeout(60_000),
    })
  } catch (error) {
    if (error instanceof DOMException && error.name === 'TimeoutError')
      throw Error('응답 대기 시간이 지났어요. 잠시 후 다시 시도하세요.')
    throw Error('로컬 서버에 연결할 수 없어요. StockDeck 실행 상태를 확인하세요.')
  }
  if (!res.ok) {
    const body: unknown = await res.json().catch(() => null)
    if (body && typeof body === 'object' && 'message' in body && typeof body.message === 'string')
      throw Error(body.message)
    throw Error('로컬 서버 요청이 실패했어요. (HTTP ' + res.status + ')')
  }
  if (res.status === 202 || res.status === 204) return undefined as T
  if (!res.headers.get('content-type')?.includes('application/json'))
    throw Error('로컬 서버를 찾을 수 없어요. docker compose up -d 또는 npm run dev로 시작하세요.')
  return res.json() as Promise<T>
}

export function post<T>(path: string, payload: unknown, signal?: AbortSignal) {
  return api<T>(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    signal,
  })
}
