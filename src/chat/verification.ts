import { listings } from '../market/catalog.ts'
import { claims, referencesIn, type Claim } from './claims.ts'
import { extractEvidence, amount, type Evidence, type Fact } from './facts.ts'
import type { Answer } from './protocol.ts'
import { maxExamples, type Check, type Review } from './review.ts'

function companies(text: string, names: Map<string, string>) {
  const codes = new Set<string>()
  for (const match of text.matchAll(/(?<![a-z0-9])\d[A-Z0-9]{5}(?![a-z0-9]|[원주])/gi))
    codes.add(match[0].toUpperCase())
  for (const word of text.match(/[가-힣a-zA-Z0-9]+/g) ?? []) {
    const code = names.get(word) ?? names.get(word.replace(/(?:의|은|는|이|가|과|와|도|에서)$/, ''))
    if (code) codes.add(code)
  }
  return codes
}

function timing(raw: string) {
  // "11월 24~30일" and "11월 24일~11월 30일" share the same end date.
  const text = raw.replaceAll(/(\d{1,2}월)\s*\d{1,2}일?\s*[~–—∼]\s*(\d{1,2}일)/g, '$1 $2')
  const dates = [
    ...text.matchAll(/((?:19|20)\d\d)[./년-]\s*(\d{1,2})[./월-]\s*(\d{1,2})(?:[T ](\d\d:\d\d))?/g),
  ]
  const last = dates.at(-1)
  const end =
    last &&
    text.slice(last.index + last[0].length).match(/^일?\s*[~–—∼]\s*(\d{1,2})[./월-]\s*(\d{1,2})/)
  const date =
    last &&
    last[1] +
      '-' +
      (end?.[1] ?? last[2]!).padStart(2, '0') +
      '-' +
      (end?.[2] ?? last[3]!).padStart(2, '0') +
      (last[4] ? 'T' + last[4] : '')
  const short = [
    ...text.matchAll(/(?<!\d)(0?[1-9]|1[0-2])(?:월\s*|[-/])(0?[1-9]|[12]\d|3[01])(?!\d)일?/g),
  ].at(-1)
  const shortDay =
    short && !date ? '-' + short[1]!.padStart(2, '0') + '-' + short[2]!.padStart(2, '0') : null
  const year = !date && text.match(/(?:^|\s|FY)((?:19|20)\d\d)(?:년|회계연도|[.\s]?[Qq]|$|\s)/)?.[1]
  const quarter = text.match(/([1-4])\s*분기|[Qq]([1-4])|([1-4])[Qq]/)
  const window = [
    ...text.matchAll(
      /(\d+)\s*(?:거래일|일간|일\s*누적|일\s*합계)|당일|오늘|하루|같은 날|마지막 (?:거래일|날)/g,
    ),
  ].at(-1)
  const span = window
    ? (window[1] ?? '1')
    : !date && !shortDay
      ? text.match(/(?:^|\s)(\d{1,2})일(?:\s|$)/)?.[1]
      : undefined
  const interval = text.match(/(1시간|15분|5분|1분|일|주|월)봉/)?.[1]
  return {
    date,
    shortDay,
    baseDate: /(?:일|\d)\s*(?:종가\s*)?(?:대비|부터)/.test(text),
    year: year ? Number(year) : undefined,
    quarter: quarter ? Number(quarter[1] ?? quarter[2] ?? quarter[3]) : undefined,
    annual: text.includes('연간'),
    span: span ? Number(span) : undefined,
    interval,
  }
}
function matchesPeriod(f: Fact, period: ReturnType<typeof timing>, drawing = false) {
  const { date, shortDay, baseDate, span, interval, year, quarter, annual } = period
  if (interval && interval !== (f.interval ?? '일')) return false
  if (f.span && span && span !== f.span) return false
  if (f.span && (date || shortDay) && !span && !f.benchmark && f.span !== 1) return false
  if (year && (f.year ?? Number(f.date?.slice(0, 4))) !== year) return false
  if (quarter && f.quarter !== quarter) return false
  if (annual && f.quarter) return false
  if (!date && !shortDay) return !f.historical || !!year || !!quarter || drawing
  const isDate = (when?: string) =>
    date ? when?.startsWith(date) : when?.slice(4, 10) === shortDay
  if (f.from && baseDate) return !!isDate(f.from)
  if (isDate(f.date)) return true
  return !drawing && (!f.date || f.metric === '지지' || f.metric === '저항') && !!isDate(f.asOf)
}

function relevant(items: Fact[], claim: Claim, names: Map<string, string>) {
  const { context, title = '', params, refs } = claim
  const listed = companies(context, names)
  const codes = listed.size ? listed : companies(title, names)
  if (codes.size > 1) return []
  const text = context + ' ' + title
  const period = timing(claim.timing ?? text)
  const market = /코스피|KOSPI/i.test(claim.label)
    ? 'KOSPI'
    : /코스닥|KOSDAQ/i.test(claim.label)
      ? 'KOSDAQ'
      : null
  const strategy = /RSI/i.test(text) ? 'RSI' : text.includes('이동평균') ? '이동평균' : null
  const candidates = items.filter((f) => {
    if (refs?.length && !refs.includes(f.ref)) return false
    if (codes.size && (!f.code || !codes.has(f.code))) return false
    if (params && params !== f.params) return false
    if (f.strategy && strategy && f.strategy !== strategy) return false
    if (f.benchmark && market && !f.benchmark.includes(market)) return false
    return matchesPeriod(f, period, claim.drawing)
  })
  // An incomplete sum must not silently inherit the last day’s value.
  if (candidates[0]?.flowWindow && !period.date && !period.shortDay && !period.span) {
    if (new Set(candidates.map((f) => f.flowWindow)).size !== 1) return []
    if (candidates[0].flowWindow > 1 && !/합계|누적|기간/.test(text)) return []
    return candidates.filter((f) => f.span === f.flowWindow)
  }
  return candidates
}

function agrees(fact: Fact, claim: Claim) {
  const { value, unit, tolerance } = claim.reading
  const scale = unit === '원' && fact.unit === '억 원' ? 1e8 : 1
  if (unit && unit !== fact.unit && scale === 1) return false
  // The provider sees up to five decimal places. Also allow half a displayed
  // increment when an answer rounds a measurement or changes denomination.
  const difference = Math.abs(value / scale - fact.value)
  if (difference <= tolerance / scale + 0.000005) return true
  // In whole 만 주 figures, a large volume may omit a remainder under 0.1%.
  return difference < claim.reading.truncated && Math.abs(value) < Math.abs(fact.value)
}

const drawingPrices = ['시가', '고가', '저가', '종가', '구간 고가', '구간 저가', '지지', '저항']
function checkValue(claim: Claim, index: Map<string, Fact[]>, names: Map<string, string>): Check {
  const result: Check = {
    where: claim.where.slice(0, 100),
    claim: (claim.label + ' ' + claim.reading.raw).slice(0, 100),
    status: 'unknown',
  }
  const items = claim.drawing
    ? drawingPrices.flatMap((m) => index.get(m) ?? [])
    : (index.get(claim.metric) ?? [])
  if (!items.length) return result
  const choices = relevant(items, claim, names)
  if (!choices.length) return result
  const discretionary = claim.drawing || claim.metric === '지지' || claim.metric === '저항'
  let fact = choices[0]!
  if (discretionary) {
    const anchor = choices.find((f) => agrees(f, claim))
    if (!anchor) return result
    fact = anchor
  } else if (
    choices.some((f) => f.code !== fact.code || f.unit !== fact.unit || f.value !== fact.value)
  ) {
    return result
  }
  const actual = [
    fact.benchmark ?? fact.name,
    fact.date,
    fact.span ? fact.span + '거래일' : null,
    amount(fact),
  ]
    .filter(Boolean)
    .join(' · ')
  return {
    ...result,
    ref: fact.ref,
    actual: actual.slice(0, 120),
    status: agrees(fact, claim) ? 'match' : 'mismatch',
  }
}

export function verifyAnswer(answer: Answer, evidence: Evidence[]): Review | undefined {
  const collected = evidence.toSorted((a, b) => a.ref - b.ref).map(extractEvidence)
  const sources = collected.map((item) => item.source)
  const facts = collected.flatMap((item) => item.facts)
  const index = new Map<string, Fact[]>()
  const names = new Map(listings.map((s) => [s.name, s.code]))
  for (const f of facts) {
    const group = index.get(f.metric)
    if (group) group.push(f)
    else index.set(f.metric, [f])
    if (f.name && f.code) {
      names.set(f.name, f.code)
      const short = f.name.replace(/^[A-Z]+(?=[가-힣]{3,}$)/, '')
      if (!names.has(short)) names.set(short, f.code)
    }
  }
  const review: Review = { sources, match: 0, mismatch: 0, unknown: 0, checks: [] }
  const examples: Record<Check['status'], Check[]> = { match: [], mismatch: [], unknown: [] }
  function add(check: Check) {
    review[check.status]++
    const group = examples[check.status]
    if (group.length < maxExamples) group.push(check)
  }
  const refs = new Set(referencesIn(answer.markdown))
  for (const block of answer.blocks) {
    if (block.type === 'plot' || block.type === 'table')
      for (const ref of referencesIn(block.title)) refs.add(ref)
    if (block.type !== 'table') continue
    for (const row of block.rows) for (const ref of referencesIn(row.join(' '))) refs.add(ref)
  }
  for (const ref of refs) {
    if (!sources.some((s) => s.available && s.ref === ref))
      add({ status: 'unknown', where: '답변 근거', claim: '근거 ' + ref + ' · 조회 자료 없음' })
  }
  for (const claim of claims(answer)) add(checkValue(claim, index, names))
  review.checks = [...examples.mismatch, ...examples.unknown, ...examples.match].slice(
    0,
    maxExamples,
  )
  return sources.length || review.checks.length ? review : undefined
}
