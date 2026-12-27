import { useEffect, useMemo, useState } from 'react'
import { Button, Segmented } from '@/ui'
import { comparisonColors } from '../ui/tokens/chart.ts'
import type { Listing } from './catalog.ts'
import { currentPeriod } from './connectionState.ts'
import { Notice } from './Notice.tsx'
import { storedSessions } from './sessions.ts'
import { resources } from './stockResources.ts'
import { useResource, useResourceVersion } from './useData.ts'
import {
  horizons,
  periodDates,
  periodLine,
  periodViews,
  shorterPeriod,
  type PeriodView,
} from './periodComparison.ts'
import { PeriodResults } from './PeriodResults.tsx'
import './period.css'

function usePeriodData(stocks: Listing[], time: number, count: number) {
  const sessions = useResource(storedSessions, true)
  const requests = useMemo(() => stocks.map((s) => resources(s.code).candles), [stocks])
  useResourceVersion(requests)
  useEffect(() => {
    for (const request of requests) request.load()
  }, [requests])
  const inputs = requests.map((request, i) => {
    const { data, loading, error } = request.read()
    const stock = stocks[i]!
    return {
      stock,
      quote: stock.quote!,
      daily: data?.get('일') ?? [],
      error,
      retry: request.refresh,
      pending: loading || (!data && !error),
    }
  })
  const bounds = { oldest: currentPeriod().oldest, latest: time }
  const records = sessions.data ?? []
  const { times, issue } = periodDates(records, bounds, count)
  const pending = inputs.filter((r) => r.pending).length
  const rows = inputs.map((input, i) => ({
    ...input,
    color: comparisonColors[i - 1] ?? 'var(--text)',
    ...(issue || input.error || input.pending
      ? { line: null, issue: input.error ?? issue }
      : periodLine(times, input.daily, input.quote)),
  }))
  const valid = rows.flatMap(({ stock, line, color }) => (line ? [{ stock, line, color }] : []))
  const excluded = rows.filter((r) => !r.line)
  const alternative =
    excluded.length && records.length && !inputs.some((r) => r.pending || r.error)
      ? shorterPeriod(records, bounds, count, inputs)
      : undefined
  return { sessions, pending, times, issue, valid, excluded, alternative }
}

export function PeriodSheet({ stocks, time }: { stocks: Listing[]; time: number }) {
  const [code, setCode] = useState(stocks[0]!.code)
  const [count, setCount] = useState(20)
  const [view, setView] = useState<PeriodView>('누적 등락률')
  const { sessions, pending, times, issue, valid, excluded, alternative } = usePeriodData(
    stocks,
    time,
    count,
  )
  const ready = sessions.data && !sessions.error && pending === 0
  return (
    <>
      <div className="period-tools row wrap">
        <div role="group" aria-label="흐름 비교 기간" className="dialog-tabs">
          {horizons.map((n) => (
            <Button key={n} aria-pressed={count === n} onClick={() => setCount(n)}>
              {n}일
            </Button>
          ))}
        </div>
        <Segmented label="기간 흐름 표시" options={periodViews} value={view} onChange={setView} />
      </div>
      <Notice state={sessions} source="시장 거래일" />
      {pending > 0 && (
        <small role="status">
          KRX 일봉 조회 중 · {stocks.length - pending}/{stocks.length}종목
        </small>
      )}
      {ready && issue && <small role="status">{issue}</small>}
      {ready && !issue && excluded.length > 0 && (
        <div className="period-exclusions">
          {excluded.map(({ stock, issue, error, retry }) => (
            <small key={stock.code} role={error ? 'alert' : 'status'}>
              {stock.name} · {issue} · 비교 제외
              {error && (
                <Button size="sm" aria-label={stock.name + ' 일봉 다시 시도'} onClick={retry}>
                  다시 시도
                </Button>
              )}
            </small>
          ))}
        </div>
      )}
      {ready && alternative && (
        <div className="row wrap">
          <small>선택 가능한 기간 중 {alternative}거래일까지 모든 종목을 비교할 수 있어요.</small>
          <Button size="sm" variant="secondary" onClick={() => setCount(alternative)}>
            {stocks.length}종목 모두 {alternative}일로 비교
          </Button>
        </div>
      )}
      {ready && !issue && !valid.length && !alternative && (
        <p role="status">
          모든 거래일에 유효한 일봉이 있는 종목이 없어요. 다른 종목이나 날짜를 선택하세요.
        </p>
      )}
      {ready && valid.length > 0 && (
        <PeriodResults
          key={times[0]}
          rows={valid}
          basis={{ code, select: setCode }}
          times={times}
          view={view}
          total={stocks.length}
        />
      )}
      <small>
        시작일 종가를 0%로 두고 매 거래일의 종가와 등락 기준가로 누적해요. 배당금은 포함하지 않아요.
        구간 중 거래 일봉이 빠진 종목은 제외해요.
      </small>
    </>
  )
}
