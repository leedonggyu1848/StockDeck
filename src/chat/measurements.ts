import type { Unit } from './facts.ts'

// Only a labelled measurement can support a numeric comparison. Dates, trading
// codes and parameter lists in a study name are not measurements.
const patterns: Record<string, RegExp> = {
  '직전 20봉 평균 거래량': /직전\s*20(?:거래일|일|봉)\s*평균\s*거래량/,
  '거래량 배수': /거래량\s*(?:배수|비율)|직전\s*20(?:거래일|일|봉)\s*평균(?:의|\s*대비)/,
  '평균 거래량': /평균\s*거래량|거래량\s*평균/,
  거래량: /거래량/,
  시가총액: /시가총액|시총/,
  거래대금: /거래대금/,
  '전일 종가': /전(?:일|거래일)\s*종가/,
  종가: /종가|마감가/,
  현재가: /현재가|최근\s*체결가/,
  '구간 고가': /(?:구간|기간)\s*(?:최)?고가|최고가/,
  '구간 저가': /(?:구간|기간)\s*(?:최)?저가|최저가/,
  고가: /고가|고점/,
  저가: /저가|저점/,
  시가: /시가/,
  등락률: /등락률|전일\s*대비|전일비/,
  지지: /지지(?:선|가|점)?/,
  저항: /저항(?:선|가|점)?/,
  '외국인 보유율': /외국인\s*보유(?:율|비중)/,
  '공매도 비중': /공매도\s*(?:비중|비율)/,
  외국인: /(?:외국인|외인)(?:\s*순매[수도])?/,
  기관: /기관(?:계|투자자)?(?:\s*순매[수도])?/,
  개인: /개인(?:투자자)?(?:\s*순매[수도])?/,
  '매출 증가율': /매출(?:액)?\s*(?:증가율|성장률|증감률|YoY)/,
  '영업이익 증가율': /영업\s*이익\s*(?:증가율|성장률|증감률|YoY)/,
  '순이익 증가율': /(?:당기)?순이익\s*(?:증가율|성장률|증감률|YoY)/,
  '영업이익률 변화': /영업\s*이익률\s*(?:변화|증감|차이)/,
  영업이익률: /영업\s*이익률|영업\s*마진|OPM/,
  영업이익: /영업\s*이익/,
  매출: /매출(?:액)?/,
  순이익: /(?:당기)?순이익/,
  배당수익률: /배당\s*수익률|시가배당률/,
  주당배당금: /주당\s*배당금|DPS/,
  PER: /PER|주가수익비율/,
  PBR: /PBR|주가순자산비율/,
  PSR: /PSR/,
  EPS: /EPS|주당순이익/,
  BPS: /BPS|주당순자산/,
  ROE: /ROE|자기자본이익률/,
  RSI: /RSI(?:\s*\(\s*\d{1,3}\s*\))?/,
  시그널: /(?:MACD\s*)?(?:시그널|신호선|signal)(?:선)?/,
  히스토그램: /(?:MACD\s*)?(?:히스토그램|histogram)/,
  MACD: /MACD(?:\s*\([\d, ]{1,16}\))?(?:선)?/,
  MA: /(?:SMA|EMA|MA)\s*\(?\d{1,3}\)?|\d{1,3}\s*(?:일|주|개월|봉)\s*(?:이동평균선?|이평선?|선)/,
  '최대 낙폭': /최대\s*낙폭|MDD/,
  '체결 수': /체결\s*(?:수|횟수)/,
  '보유 수익률': /(?:단순\s*)?보유\s*수익률/,
  '전략 수익률': /전략\s*수익률/,
  '시장 수익률':
    /(?:예시\s*)?(?:KOSPI|KOSDAQ|코스피|코스닥|시장)(?:\s*(?:동일가중|지수))?\s*수익률/,
  '업종 수익률': /(?:업종|섹터)(?:\s*(?:동일가중|지수))?\s*수익률/,
  '시장 초과수익률': /시장\s*(?:대비\s*)?초과\s*수익률/,
  '업종 초과수익률': /(?:업종|섹터)\s*(?:대비\s*)?초과\s*수익률/,
  '기간 수익률': /\d{1,3}\s*(?:거래일|일|주|개월|봉)\s*수익률/,
  '구간 수익률': /(?:구간\s*)?수익률|첫\s*시가\s*대비\s*(?:마지막\s*)?종가\s*(?:상승률|등락률)/,
}
const names = Object.keys(patterns)
const pattern = new RegExp(
  Object.values(patterns)
    .map((r) => '(' + r.source + ')')
    .join('|'),
  'gi',
)

export function* measurements(text: string) {
  for (const match of text.matchAll(pattern)) {
    const label = match[0]
    const digits = label.match(/\d+/g)
    let metric = names[match.slice(1).findIndex((v) => v !== undefined)]!
    if (metric === 'MA') metric = (/^EMA/i.test(label) ? 'EMA' : 'MA') + digits?.[0]
    if (metric === '기간 수익률') metric = digits?.[0] + '봉 수익률'
    const params = metric === 'RSI' || metric === 'MACD' ? digits?.join(',') : undefined
    yield { metric, label, params, start: match.index, end: match.index + label.length }
  }
}

const quantity = /^(?:[+-]?)(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?/
const unitPattern = /^(?:%[pP]|%포인트|%|배|회|(?:조|억|천만|백만|십만|만|천)(?:\s*[원주])?|원|주)/
const scales: Record<string, number> = {
  조: 1e12,
  억: 1e8,
  천만: 1e7,
  백만: 1e6,
  십만: 1e5,
  만: 1e4,
  천: 1e3,
}

function units(raw: string): { scale: number; unit: Unit | undefined } {
  const token = raw.replaceAll(/\s/g, '')
  const scale = scales[token.replace(/[원주]$/, '')] ?? 1
  if (token.endsWith('주')) return { scale, unit: '주' }
  if (token.endsWith('원') || scale > 1) return { scale, unit: '원' }
  if (token.startsWith('%') && token !== '%') return { scale, unit: '%p' }
  return { scale, unit: token === '%' || token === '배' || token === '회' ? token : undefined }
}

export function readAmount(input: string, hint = '') {
  const text = input
    .trim()
    .replace(/^[−–]/, '-')
    .replace(/^([+-])\s+/, '$1')
  const first = quantity.exec(text)?.[0]
  if (!first) return
  const tail = text.slice(first.length).trimStart()
  // Reject a date or a lookback such as "20일선" in place of a value.
  if (/^(?:년|월|일|거래일|분기|개월|분봉|봉|차|번째|위|번|:\d|[-./·]\d|,\d)/.test(tail)) return
  const suffix = unitPattern.exec(tail)?.[0]
  const descriptor = hint.match(
    /(?:^|[(/\s])((?:조|억|천만|백만|십만|만|천)?\s*[원주]|조|억|%[pP]?|배|회)(?:\)|$|\s)/,
  )?.[1]
  let { unit, scale } = units(suffix ?? descriptor ?? '')
  let raw = first + (suffix ?? '')
  let value = Number(first.replaceAll(',', '')) * scale
  let last = first
  let remainder = tail.slice(suffix?.length ?? 0).trimStart()
  // Mixed Korean denominations e.g. 32조 8,100억 원 or 142만 5천 주.
  if (suffix && scale > 1) {
    const rest = remainder
    const next = quantity.exec(rest)?.[0]
    const second = next && unitPattern.exec(rest.slice(next.length).trimStart())?.[0]
    if (next && second) {
      const smaller = units(second)
      if (smaller.scale < scale && (smaller.unit === '원' || smaller.unit === '주')) {
        unit = smaller.unit
        scale = smaller.scale
        last = next
        remainder = rest.slice(next.length).trimStart().slice(second.length).trimStart()
        raw += ' ' + next + second
        value += (first.startsWith('-') ? -1 : 1) * Number(next.replaceAll(',', '')) * scale
      }
    }
  }
  if (!Number.isFinite(value)) return
  const precision = last.split('.')[1]?.length ?? 0
  return {
    raw: raw + (!suffix && descriptor ? descriptor.trim() : ''),
    value,
    unit,
    tolerance: 0.5 * scale * 10 ** -precision,
    truncated:
      unit === '주' && scale > 1 && !precision && Math.abs(value) >= 1000 * scale ? scale : 0,
    tail: remainder,
  }
}
