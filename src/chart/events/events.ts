import { eventColors } from '../../ui/tokens/chart.ts'
import type { Filing } from '../../market/api.ts'
import { getBars, resources } from '../../market/data.ts'
import { reports } from '../../market/company.ts'
import { actions, quarterReports } from '../../market/history.ts'
import type { Listing } from '../../market/catalog.ts'
import { clock, day, eok, won } from '../../market/format.ts'
import {
  isIntraday,
  resolvePriceBasis,
  type Pricing,
  type Bar,
  type Interval,
} from '../../market/series.ts'
import type { EventKind, Events, Memo } from './model.ts'
import { indexForTime, type Geometry } from '../geometry.ts'

export type ChartEvent = {
  time: number
  kind: EventKind
  title: string
  body: string
  memo?: Memo
  receipt?: string
  index: number
}
export const styles: Record<EventKind, { symbol: string; color: string }> = {
  실적: { symbol: 'E', color: eventColors.실적 },
  배당: { symbol: 'D', color: eventColors.배당 },
  분할: { symbol: 'S', color: eventColors.분할 },
  공시: { symbol: '공', color: eventColors.공시 },
  뉴스: { symbol: 'N', color: eventColors.뉴스 },
  매수: { symbol: 'B', color: eventColors.매수 },
  매도: { symbol: 'S', color: eventColors.매도 },
  노트: { symbol: '✎', color: eventColors.노트 },
}
export function dateTime(time: number, interval: Interval) {
  return day(time) + (isIntraday(interval) ? ' ' + clock(time) : '')
}
export function filingKind(title: string): EventKind {
  const normalized = title.replace(/[\sㆍ·,]/g, '')
  if (/(현금현물|현금|현물|주식)배당결정/.test(normalized)) return '배당'
  if (/주식(분할|병합)결정/.test(normalized)) return '분할'
  return '공시'
}
export function eventsFor(
  stock: Listing,
  bars: readonly Bar[],
  interval: Interval,
  choice: boolean | Pricing,
  events: Events,
  archived: readonly Filing[] = [],
) {
  const list: ChartEvent[] = []
  const last = bars.at(-1)
  if (!last) return list
  const add = (
    time: number,
    kind: EventKind,
    title: string,
    body: string,
    detail?: Pick<ChartEvent, 'memo' | 'receipt'>,
  ) => {
    if (detail?.receipt && time > (last.endTime ?? last.time)) return
    const index = indexForTime(bars, time, interval)
    if (index === null) return
    list.push({ time, kind, title, body, ...detail, index })
  }
  if (stock.quote) {
    const { profile, financials, filings, quarters } = resources(stock.code)
    const recent = filings.read().data?.data ?? profile.read().data?.data.filings ?? []
    // 연도별 공시와 최근 1년 목록의 겹치는 접수번호를 한 번만 표시한다.
    const seen = new Set<string>()
    for (const f of [...recent, ...archived]) {
      if (seen.has(f.receipt)) continue
      seen.add(f.receipt)
      const kind = filingKind(f.title)
      const note =
        kind === '배당'
          ? '배당 결정 접수일 · 배당락일 별도'
          : kind === '분할'
            ? '주식 수 변경 결정 접수일 · 효력 발생일 별도'
            : '공시 접수일'
      add(f.time, kind, f.title, f.filer + ' · ' + note + ' · OpenDART 접수번호 ' + f.receipt, {
        receipt: f.receipt,
      })
    }
    for (const r of quarters.read().data?.data ?? []) {
      if (r.quarter === 4) continue // 사업보고서는 연간 실적으로 한 번만 표시한다.
      const items = [
        r.sales === null ? '' : '매출 ' + eok(r.sales),
        r.profit === null ? '' : '영업이익 ' + eok(r.profit),
        r.net === null ? '' : '순이익 ' + eok(r.net),
      ].filter(Boolean)
      add(
        r.time,
        '실적',
        r.year + '년 ' + r.quarter + '분기 실적 접수',
        items.join(' · ') || 'OpenDART',
        { receipt: r.receipt },
      )
    }
    for (const r of financials.read().data?.data ?? []) {
      const items = [
        r.sales === null ? '' : '매출 ' + eok(r.sales),
        r.profit === null ? '' : '영업이익 ' + eok(r.profit),
        r.eps === null ? '' : 'EPS ' + won(r.eps),
      ].filter(Boolean)
      add(r.time, '실적', r.year + '년 사업보고서 접수', items.join(' · ') || 'OpenDART', {
        receipt: r.receipt,
      })
    }
  } else {
    for (const a of actions(stock)) {
      if (a.kind === 'split')
        add(
          a.time,
          '분할',
          '주식 분할',
          '가상 분할 비율 1 대 ' +
            a.amount +
            ' · 차트 설정에서 수정주가를 해제해 가격 변화를 확인하세요.',
        )
      else add(a.time, '배당', '배당락', '보통주 1주당 가상 배당금 ' + won(a.amount))
    }
    for (const r of quarterReports(stock)) {
      add(
        r.time,
        '실적',
        r.year + '년 ' + r.quarter + '분기 실적 발표',
        '최근 12개월 매출액 ' +
          eok(r.sales) +
          ' · 영업이익 ' +
          eok(r.profit) +
          ' · EPS ' +
          won(r.eps),
      )
    }
    for (const r of reports(stock)) {
      if (r.label === '실적') continue
      add(
        Date.parse(r.date.replaceAll('.', '-')),
        r.label === '공시' ? '공시' : '뉴스',
        r.title,
        r.body,
      )
    }
    // 과거 구간에도 가격 시계열에서 재현할 수 있는 모의 기사를 제공한다.
    const daily = getBars(stock)
    for (let i = 0; i < daily.length; i++) {
      const b = daily[i],
        prev = daily[i - 1]
      if (!b || !prev || (daily.length - i) % 47 !== 15) continue
      add(
        b.time,
        '뉴스',
        stock.name + ' 거래 동향',
        day(b.time) +
          ' 종가 ' +
          won(b.close) +
          ' · 전 거래일 ' +
          won(prev.close) +
          ' · ' +
          stock.sector +
          ' 업종 시황 예시',
      )
    }
  }
  for (const m of events.memos) {
    if (m.code !== stock.code) continue
    const span =
      dateTime(m.time, m.interval) + (m.end === m.time ? '' : ' – ' + dateTime(m.end, m.interval))
    add(m.time, '노트', span + ' · ' + m.interval + '봉', m.text, { memo: m })
  }
  const trades = events.trades
  if (
    trades?.code === stock.code &&
    trades.interval === interval &&
    resolvePriceBasis(interval, trades) === resolvePriceBasis(interval, choice)
  )
    for (const f of trades.fills) {
      const side = f.side === 'buy' ? '매수' : '매도'
      add(f.time, side, '백테스트 ' + side, interval + '봉 체결가 ' + won(f.price) + ' 모의 체결')
    }
  return list.sort((a, b) => b.time - a.time)
}

export function eventGroups(g: Geometry, items: readonly ChartEvent[]) {
  const groups: { x: number; items: ChartEvent[]; kind: EventKind }[] = []
  if (!g.priceBottom) return groups
  for (const item of items) {
    if (item.index < g.start || item.index >= g.start + g.count) continue
    const x = Math.max(11, Math.min(g.plotWidth - 11, g.x(item.index)))
    const last = groups.at(-1)
    if (last && last.x - x < 24) last.items.push(item)
    else groups.push({ x, items: [item], kind: item.kind })
  }
  return groups
}
