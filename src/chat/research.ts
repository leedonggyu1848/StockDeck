import { findListing, listings } from '../market/catalog.ts'
import { intervals } from '../market/series.ts'
import { maxPrefetch, type ChatRequest, type Query } from './protocol.ts'

type Context = ChatRequest['context']
type Kind = Query['kind']

// Match listed names before shorter prefixes (e.g. 삼성전자우 and 삼성전자). Avoid
// fuzzy search here: an ambiguous request should be resolved by the assistant.
function mentioned(text: string) {
  const matches: { code: string; start: number; end: number }[] = []
  const normalized = text.toLowerCase()
  for (const token of text.matchAll(/(?<![a-z0-9])[0-9][a-z0-9]{5}(?![a-z0-9])/gi)) {
    const code = token[0].toUpperCase()
    if (findListing(code)) matches.push({ code, start: token.index, end: token.index + 6 })
  }
  for (const stock of listings) {
    const shortName = stock.name.replace(/^[A-Z]+(?=[가-힣]{3,}$)/, '')
    const terms = new Set([stock.name, shortName, ...stock.alias.split(' ')])
    for (const term of terms) {
      if (term.length < 2 || (term !== stock.name && term.length < 3)) continue
      const start = normalized.indexOf(term.toLowerCase())
      if (start === -1 || /[가-힣a-z0-9]/.test(normalized[start - 1] ?? '')) continue
      const end = start + term.length
      if (
        /^[가-힣a-z0-9]/.test(normalized.slice(end)) &&
        !/^(?:의|도|와|과|을|를|이|가|은|는|랑|하고|만|에서|보다|까지|주가|차트|분석|실적|시세|수급|종가|전망|비교|per|pbr|rsi|macd)(?:$|[^a-z0-9가-힣])/.test(
          normalized.slice(end),
        )
      )
        continue
      matches.push({ code: stock.code, start, end })
    }
  }
  const codes = new Set<string>()
  let through = -1
  for (const match of matches.sort((a, b) => a.start - b.start || b.end - a.end)) {
    if (match.start < through) continue
    codes.add(match.code)
    through = match.end
  }
  return [...codes]
}

const calendarDate = /(20\d\d|19\d\d)\s*[./년-]\s*(\d{1,2})\s*[./월-]\s*(\d{1,2})일?/
function dateLimit(question: string) {
  const match = question.match(calendarDate)
  if (!match) return null
  const date = [match[1], match[2]!.padStart(2, '0'), match[3]!.padStart(2, '0')].join('-')
  return Number.isFinite(Date.parse(date)) && new Date(date).toISOString().startsWith(date)
    ? date
    : undefined
}

function intent(words: string) {
  const compare = /비교|둘중|어느쪽|vs/.test(words)
  const chart =
    /차트|지지|저항|추세|캔들|주봉|월봉|분봉|이평|이동평균|거래량|macd|rsi|볼린저|매물대|기술적|수익률|이격도|골든크로스|데드크로스/.test(
      words,
    ) ||
    (words.includes('일봉') && !words.includes('종가'))
  const movement =
    /급등|급락|왜.*(올|오르|떨|내리|빠지|상승|하락|강세|약세|오른|빠졌)|(?:등락|상승|하락|주가).*(이유|원인|배경)/.test(
      words,
    )
  const value = /밸류|가치평가|저평가|고평가|적정가|저렴|비싼|per|pbr|roe|eps|bps|배당수익률/.test(
    words,
  )
  const finance = /실적|재무|매출|영업이익|순이익|이익률|수익성|성장률|펀더멘털/.test(words)
  const flows = /수급|외인|외국인|기관|순매수|순매도|공매도/.test(words)
  const filing = /공시|사업보고서|분기보고서/.test(words)
  const backtest = /백테스트|전략검증|전략비교|모의매매/.test(words)
  const price = /현재가|체결가|실시간시세|지금가격/.test(words)
  const quote = /종가|전일비|시가총액|시총|시세|거래대금|등락률|주가/.test(words)
  const comprehensive =
    /종합분석|종합적으로|전반적|심층분석|기업분석|종목분석|투자분석/.test(words) ||
    (!chart &&
      !movement &&
      !finance &&
      !flows &&
      !value &&
      !filing &&
      !backtest &&
      (/분석|전망|진단|어때|괜찮|매수해도|사도될/.test(words) || (compare && !quote && !price)))
  return {
    chart,
    compare,
    comprehensive,
    movement,
    value,
    finance,
    flows,
    filing,
    backtest,
    price,
    quote,
  }
}

function targets(
  text: string,
  words: string,
  context: Context,
  previous: string | undefined,
  { chart, compare }: ReturnType<typeof intent>,
) {
  const explicit = mentioned(text)
  // Don't substitute the chat's stock for an unrecognized company name.
  const target = text.match(
    /(?:^|\s)([a-z가-힣]{2,}?)\s+(?:주가|실적|종가|현재가|차트|분석|전망|수급|per|pbr|종목|기업)/,
  )?.[1]
  if (
    !explicit.length &&
    target &&
    !/^(?:지금|현재|실시간|오늘|최근|직전|최신|이전|선택|화면|해당|보유|방금|앞서|위의|우리|외국인|기관|연간|분기|시장|일봉|주봉|월봉|기업|주가|종목|가치|기본|이유|원인|배경|등락|상승|하락|기준|동안|올해|지난|작년|기술|심층|종합|전반|재무|추세|수급|이평|실적|차트|지표|저평가|고평가|지지|저항|rsi|macd|per|pbr)/.test(
      target,
    )
  )
    return []
  let codes = explicit
  if (!codes.length && previous && /앞|이전|방금|위의|둘|두종목|그종목|두회사|이어서/.test(words))
    codes = mentioned(previous)
  if (!codes.length && compare && /차트|둘|두종목|두회사|각각|모두/.test(words))
    codes = [...new Set(context.charts.map((c) => c.code))]
  if (!codes.length) {
    if (/\d{6}/.test(text)) return []
    codes = [
      chart && context.charts.length && /이차트|현재차트|화면|선택한차트/.test(words)
        ? context.charts[0]!.code
        : context.code,
    ]
  }
  return codes
}

type ChartIntent = {
  words: string
  intervalsAsked: readonly Query['interval'][]
  count: number | null
  multi: boolean
  until: Query['until']
  chart: boolean
  movement: boolean
  code: string
}
function chartQueries(
  add: (kind: Kind, count: number | null, interval: Query['interval']) => void,
  context: Context,
  { words, intervalsAsked, count, multi, until, chart, movement, code }: ChartIntent,
) {
  const interval =
    intervalsAsked[0] ??
    (chart && !movement && !multi
      ? context.charts.find((c) => c.code === code)?.interval
      : undefined) ??
    '일'
  const visible =
    !multi &&
    !movement &&
    !until &&
    !count &&
    chart &&
    !/최근|최신|지금/.test(words) &&
    context.charts.some((c) => c.code === code && c.interval === interval)
  add(visible ? 'chart' : 'candles', visible ? null : (count ?? 60), interval)
  for (const other of intervalsAsked.slice(1)) add('candles', count ?? 60, other)
  if (
    chart &&
    /차트분석|기술적분석|추세분석/.test(words) &&
    !/만|일봉|주봉|월봉|분봉|화면|이차트/.test(words) &&
    interval === '일'
  )
    add('candles', 52, '주')
}

// A date, a moving-average period and a lookback are different. Keep the
// scope of each explicit lookback, e.g. "60거래일 차트와 5거래일 수급".
function lookbacks(words: string, goal: ReturnType<typeof intent>, until: string | null) {
  const clean = words.replace(calendarDate, '')
  const periods = [
    ...clean.matchAll(
      /(?<!\d)((?:\d{1,4}[,·/]){0,3}\d{1,4})(?:거래일|일간|개봉|봉|일동안|일치|일(?!선|이평|이동|평균|봉|째|정))/g,
    ),
  ]
  const flowCounts = new Set<number>()
  let count: number | null = null
  const prefix = clean.slice(0, periods[0]?.index ?? 0)
  const preceding =
    periods.length > 1 && /(?:차트|캔들|수급|추세|거래량|순매수|순매도)$/.test(prefix)
  for (const [i, period] of periods.entries()) {
    const before = periods[i - 1]
    const part = preceding
      ? clean.slice(before ? before.index + before[0].length : 0, period.index)
      : clean.slice(period.index + period[0].length, periods[i + 1]?.index)
    const scope = intent(part)
    const candles = scope.chart || scope.backtest || scope.movement || scope.quote
    for (const size of period[1]!.split(/[,·/]/).map(Number)) {
      if (!size) continue
      if (candles || !scope.flows || !goal.flows) count = Math.max(count ?? 0, Math.min(size, 5000))
      if (scope.flows || !candles || !goal.flows) flowCounts.add(Math.min(size, 20))
    }
  }
  if (!flowCounts.size)
    flowCounts.add((until || /오늘|하루|당일/.test(clean)) && goal.flows && !goal.movement ? 1 : 5)
  return { count, flowCounts }
}

function earningsQueries(add: (kind: Kind, size: number) => void, words: string) {
  const years = words.match(/(\d{1,2})(?:개년|년간)/)?.[1]
  const quarters = words.match(/(?:최근|지난)(\d{1,2})개?분기/)?.[1]
  const historical = /(?:19|20)\d\d년/.test(words.replace(calendarDate, ''))
  const annual = !!years || /연간|연도별/.test(words) || historical
  if (!/분기/.test(words) || /연간|연도|종합/.test(words))
    add('financials', years ? Math.min(Number(years) || 3, 12) : historical ? 12 : 3)
  if (!annual || /분기/.test(words))
    add('quarters', quarters ? Math.min(Number(quarters) || 5, 12) : historical ? 12 : 5)
}

function skipPrefetch(text: string, words: string) {
  if (
    /조회하지|조회없이|검색하지|검색없이|조회금지|조회제외|사용법|어떻게사용|무슨뜻|무엇인가|알려진정보만/.test(
      words,
    )
  )
    return true
  if (/뭐야[?]?$/.test(words) && !/종가|현재가|시세|원인|이유/.test(words)) return true
  if (
    /계산법|계산방법|개념|정의|사용방법|새창|차트열|화면배치|도형삭제|추가해|설정해/.test(words) &&
    !/분석|비교|추이|실적|저항|지지/.test(words)
  )
    return true
  // Relative dates and date ranges need interpretation, don't mix in today's quote.
  const rest = words.replace(calendarDate, '')
  if (
    /\d{1,2}월(?:\d|초|중|말|기준|까지|주가|종가|시세|수급)|(?:19|20)\d\d(?:[./-]\d{1,2}|년\d{1,2}월)|[~∼–]\d{1,2}[-./]\d/.test(
      rest,
    )
  )
    return true
  if (/(?:19|20)\d\d년/.test(rest) && /종가|주가|차트|현재가|수급|시세|per|pbr/.test(rest))
    return true
  if (
    /어제|그제|지난주|지난달|작년말|당시|기준일이전/.test(words) ||
    (text.match(/(?:19|20)\d\d[./년-]\s*\d{1,2}[./월-]/g)?.length ?? 0) > 1
  )
    return true
  if (/순위|상위|랭킹|종목추천|종목찾|종목선정|상승률순|하락률순/.test(words)) return true
  return false
}

// Only plan read-only lookups. Never send previous questions, hidden chart IDs or drafts.
export function researchPlan(question: string, context: Context, previous?: string): Query[] {
  const text = question.trim().toLowerCase()
  const words = text.replaceAll(/\s/g, '')
  const until = dateLimit(text)
  if (until === undefined || skipPrefetch(text, words)) return []
  const goal = intent(words)
  const {
    chart,
    compare,
    comprehensive,
    movement,
    value,
    finance,
    flows,
    filing,
    backtest,
    price,
    quote,
  } = goal
  const codes = targets(text, words, context, previous, goal)
  if (!codes.length || codes.length > maxPrefetch) return []
  const multi = compare || codes.length > 1
  const intervalsAsked = intervals.filter(
    (i) =>
      new RegExp('(?:^|[^0-9])' + i + '봉').test(words) ||
      (i.endsWith('분') && new RegExp('(?:^|[^0-9])' + i + '차트').test(words)),
  )
  const { count, flowCounts } = lookbacks(words, goal, until)
  const plans: Query[] = []
  function add(kind: Kind, size: number | null = null, interval: Query['interval'] = null) {
    // Keep coverage symmetric across companies even at the lookup limit.
    if (plans.length + codes.length > maxPrefetch) return
    for (const subject of codes) {
      if (
        plans.some(
          (q) =>
            q.kind === kind && q.subject === subject && q.interval === interval && q.count === size,
        )
      )
        continue
      plans.push({ kind, subject, interval, count: size, until: until ?? null })
    }
  }
  if (backtest) add('backtest', count, intervalsAsked[0] ?? '일')
  if (price && !until && context.mode === 'live') add('price')
  if (/호가/.test(words) && !until && context.mode === 'live') add('orderbook')
  if (movement || price || (quote && !chart) || (comprehensive && !multi)) {
    if (!until) add('quote')
    else if (!chart && !movement && !comprehensive) add('candles', 1, '일')
  }
  if (value || comprehensive) add('valuation', 1)
  if (finance || comprehensive || /저평가|고평가|가치평가|밸류/.test(words)) {
    earningsQueries(add, words)
  }
  if ((chart && !backtest) || movement || comprehensive) {
    chartQueries(add, context, {
      words,
      intervalsAsked,
      count,
      multi,
      until,
      chart,
      movement,
      code: codes[0]!,
    })
  }
  if (flows || movement || comprehensive) for (const size of flowCounts) add('flows', size)
  if (filing || movement || comprehensive) add('filings', 5)
  if (/기업개요|회사소개|기업소개/.test(words) && !until) add('profile')
  return plans
}
