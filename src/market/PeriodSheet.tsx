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
  type PeriodView,
} from './periodComparison.ts'
import { PeriodResults, type PeriodBasis } from './PeriodResults.tsx'
import './period.css'

export function PeriodSheet({ stocks, time }: { stocks: Listing[]; time: number }) {
  const sessions = useResource(storedSessions, true)
  const [code, setCode] = useState(stocks[0]!.code)
  const [count, setCount] = useState(20)
  const [view, setView] = useState<PeriodView>('누적 등락률')
  const range = useMemo(
    () =>
      sessions.data &&
      periodDates(sessions.data, { oldest: currentPeriod().oldest, latest: time }, count),
    [sessions.data, time, count],
  )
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
      {range &&
        !sessions.error &&
        (range.issue ? (
          <p role="status">{range.issue}</p>
        ) : (
          <PeriodData
            stocks={stocks}
            times={range.times}
            view={view}
            basis={{ code, select: setCode }}
          />
        ))}
    </>
  )
}

function PeriodData({
  basis,
  stocks,
  times,
  view,
}: {
  basis: PeriodBasis
  stocks: Listing[]
  times: number[]
  view: PeriodView
}) {
  const requests = useMemo(() => stocks.map((s) => resources(s.code).candles), [stocks])
  useResourceVersion(requests)
  useEffect(() => {
    for (const request of requests) request.load()
  }, [requests])
  const valid = []
  const issues = []
  let pending = 0
  for (const [i, request] of requests.entries()) {
    const stock = stocks[i]!
    const { data, loading, error } = request.read()
    if (loading || (!data && !error)) {
      pending++
      continue
    }
    const { line, issue } = error
      ? { line: null, issue: error }
      : periodLine(times, data?.get('일') ?? [], stock.quote!)
    if (line) {
      valid.push({ stock, line, color: comparisonColors[i - 1] ?? 'var(--text)' })
    } else {
      issues.push(
        <small key={stock.code} role={error ? 'alert' : 'status'}>
          {stock.name} · {issue} · 비교 제외
          {error && (
            <Button size="sm" aria-label={stock.name + ' 일봉 다시 시도'} onClick={request.refresh}>
              다시 시도
            </Button>
          )}
        </small>,
      )
    }
  }
  return (
    <>
      {pending > 0 ? (
        <small role="status">
          KRX 일봉 조회 중 · {stocks.length - pending}/{stocks.length}종목
        </small>
      ) : (
        <>
          {valid.length ? (
            <PeriodResults
              key={times[0]}
              rows={valid}
              basis={basis}
              times={times}
              view={view}
              total={stocks.length}
            />
          ) : (
            <p role="status">
              이 기간의 모든 거래일에 유효한 일봉이 있는 종목이 없어요. 기간을 줄이거나 다른 종목을
              선택하세요.
            </p>
          )}
          {issues}
        </>
      )}
      <small>
        시작일 종가를 0%로 두고 매 거래일의 종가와 등락 기준가로 누적해요. 배당금은 포함하지 않아요.
        구간 중 거래 일봉이 빠진 종목은 제외해요.
      </small>
    </>
  )
}
