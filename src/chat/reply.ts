import { listings, type Listing } from '../market/catalog.ts'
import { flowTotal, flows, fundamentals, periodReturn } from '../market/company.ts'
import { change, eok, percent, signed, won } from '../market/format.ts'
import { getBars } from '../market/mock.ts'
import type { Question } from './model.ts'
import { simulate, type Report } from './simulation.ts'

export function mentionedStock(text: string, current: Listing) {
  const query = text.replaceAll(' ', '').toLowerCase()
  let longest = 0
  let found = current
  for (const stock of listings) {
    const names = [
      stock.name,
      stock.code,
      stock.alias,
      ...stock.alias.split(' ').filter((x) => x.length >= 3),
    ]
    for (const name of names) {
      const token = name.replaceAll(' ', '').toLowerCase()
      if (token.length > longest && query.includes(token)) {
        longest = token.length
        found = stock
      }
    }
  }
  return found
}

type Reply =
  | { kind: 'simulation'; report: Report }
  | { kind: 'summary'; text: string; link: 'company' | 'chart' }
  | { kind: 'help' }

export function reply({ text, stock }: Question): Reply {
  if (/rsi|백\s*테스트|이동평균|이평선|골든크로스|전략/i.test(text)) {
    const strategy = /이동평균|이평선|골든크로스/.test(text) ? '이동평균' : 'RSI'
    const years = Number(text.match(/(\d+)\s*년/)?.[1] ?? 3)
    if (years < 1 || years > 5 || /볼린저|macd|스토캐스틱|분봉/i.test(text)) return { kind: 'help' }
    const report = simulate(getBars(stock), strategy, years)
    if (report) return { kind: 'simulation', report }
  }
  if (/수급|외국인|기관|순매수/.test(text)) {
    const sum = flowTotal(flows(stock).slice(0, 5))
    return {
      kind: 'summary',
      link: 'company',
      text: `${stock.name}의 최근 5거래일 순매수는 외국인 ${signed(sum.foreign)}억 원, 기관 ${signed(sum.institute)}억 원, 개인 ${signed(sum.retail)}억 원이에요.`,
    }
  }
  const priceRequest = /주가|시세|가격|현재가|차트|흐름|수익률|종가/.test(text)
  if (
    /재무|기업|회사|매출|실적|per|pbr|배당/i.test(text) ||
    (!priceRequest && text.includes('분석'))
  ) {
    const f = fundamentals(stock)
    return {
      kind: 'summary',
      link: 'company',
      text: `${stock.name}의 2025년 매출은 ${eok(stock.sales)} 원, 영업이익은 ${eok(stock.profit)} 원이에요. 영업이익률은 ${f.margin.toFixed(1)}%, PBR은 ${stock.pbr.toFixed(2)}배, ${stock.per ? 'PER은 ' + stock.per.toFixed(1) + '배예요.' : '적자로 PER을 표시하지 않아요.'} 배당수익률은 ${f.yieldRate.toFixed(2)}%예요.`,
    }
  }
  if (priceRequest || text.includes('요약')) {
    const f = fundamentals(stock)
    return {
      kind: 'summary',
      link: 'chart',
      text: `${stock.name}의 종가는 ${won(stock.price)}(${percent(change(stock))})이에요. 최근 20거래일 수익률은 ${percent(periodReturn(stock, 20))}이고, 52주 가격 범위는 ${won(f.low)}~${won(f.high)}이에요.`,
    }
  }
  return { kind: 'help' }
}
