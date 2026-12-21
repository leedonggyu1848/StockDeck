import type { Listing } from './catalog.ts'
import { day, percent, won, number } from './format.ts'
import { getBars, sampleEnd } from './mock.ts'

export function fundamentals(stock: Listing) {
  const data = getBars(stock)
  const year = data.slice(-52 * 5)
  const volume = data.at(-1)?.volume ?? 0
  return {
    high: Math.max(...year.map((b) => b.high)),
    low: Math.min(...year.map((b) => b.low)),
    volume,
    yieldRate: (stock.dividend / stock.price) * 100,
    roe: stock.per ? (stock.pbr / stock.per) * 100 : null,
    margin: (stock.profit / stock.sales) * 100,
    eps: stock.per ? stock.price / stock.per : null,
    bps: stock.price / stock.pbr,
  }
}

export function annualResults(stock: Listing) {
  return [2022, 2023, 2024, 2025].map((year, index) => {
    const factor = Math.cos(year + Number(stock.code)) * 0.12
    const sales =
      index === 3 ? stock.sales : Math.round(stock.sales * (0.78 + index * 0.06 + factor))
    const profit =
      index === 3 ? stock.profit : Math.round(stock.profit * (0.58 + index * 0.09 + factor * 3))
    return { year, sales, profit, margin: (profit / sales) * 100 }
  })
}

export function flows(stock: Listing) {
  return getBars(stock)
    .slice(-20)
    .reverse()
    .map((b, i) => {
      const amount = (b.volume * b.close) / 1e8
      const phase = (Number(stock.code) % 83) + i * 0.76
      const foreign = Math.round(amount * (0.018 + 0.082 * Math.sin(phase)))
      const institute = Math.round(amount * (0.012 + 0.051 * Math.cos(phase * 0.7)))
      return { date: day(b.time).slice(5), foreign, institute, retail: -foreign - institute }
    })
}

export function flowTotal(rows: ReturnType<typeof flows>) {
  return rows.reduce(
    (sum, row) => ({
      foreign: sum.foreign + row.foreign,
      institute: sum.institute + row.institute,
      retail: sum.retail + row.retail,
    }),
    { foreign: 0, institute: 0, retail: 0 },
  )
}

export function periodReturn(stock: Listing, period: number) {
  const bars = getBars(stock)
  const previous = bars.at(-period - 1)?.close ?? stock.price
  return (stock.price / previous - 1) * 100
}

export function reports(stock: Listing) {
  const f = fundamentals(stock)
  return [
    {
      label: '시황',
      date: day(sampleEnd),
      title: stock.name + ' 최근 20거래일 수익률 ' + percent(periodReturn(stock, 20)),
      body:
        '최근 52주 동안 최저 ' + won(f.low) + '에서 최고 ' + won(f.high) + ' 사이에 거래됐어요.',
    },
    {
      label: '공시',
      date: '2026.11.20',
      title: '기업설명회 개최 안내',
      body:
        stock.name +
        '의 주요 사업과 ' +
        stock.sector +
        ' 부문 현황을 공유하는 기업설명회 예시예요.',
    },
    {
      label: '실적',
      date: '2026.03.31',
      title: '2025년 연간 실적 요약',
      body:
        '매출액 ' +
        number(stock.sales) +
        '억 원' +
        ', 영업이익 ' +
        number(stock.profit) +
        '억 원' +
        ', 영업이익률 ' +
        f.margin.toFixed(1) +
        '%예요.',
    },
    {
      label: '공시',
      date: '2026.02.28',
      title: '현금배당 관련 안내',
      body: stock.dividend
        ? '보통주 1주당 연간 배당금은 ' + won(stock.dividend) + '이에요.'
        : '이 예시에서는 연간 배당금이 없어요.',
    },
  ]
}
