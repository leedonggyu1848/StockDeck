import { lazy, Suspense, useMemo, useState } from 'react'
import type { Listing } from '../../market/catalog.ts'
import { Button } from '@/ui'
import { rangeChange } from '../../market/dailyChange.ts'
import { day, number, percent, tone, won } from '../../market/format.ts'
import { Notice } from '../../market/Notice.tsx'
import { storedSessions } from '../../market/sessions.ts'
import { referenceChanges, type Bar } from '../../market/series.ts'
import { useResource } from '../../market/useData.ts'

const BasisChart = lazy(() =>
  import('./BasisChart.tsx').catch(() => ({
    default: () => <p role="alert">비교 그래프를 불러오지 못했어요. 페이지를 새로고침하세요.</p>,
  })),
)

type Props = {
  stock: Listing
  focus?: number
  daily: readonly Bar[]
  from: number
  through: number
  rawRate: number
  jump: (time: number) => void
}

export function PriceBasisNotice({ stock, focus, daily, from, through, rawRate, jump }: Props) {
  const [expanded, setExpanded] = useState(focus != null)
  const sessions = useResource(storedSessions, true)
  const changes = useMemo(() => referenceChanges(daily, from, through), [daily, from, through])
  const report = useMemo(
    () => sessions.data && rangeChange(daily, sessions.data, from, through),
    [daily, sessions.data, from, through],
  )
  const gaps = report
    ? ([
        ['유효 일봉 없음', report.absent],
        ['거래일 미확인', report.unchecked],
        ['등락 기준가 없음', report.noBase],
        ['일봉 중복', report.duplicate],
      ] as const)
    : []
  const missing = gaps.filter(([, dates]) => dates.length)
  const status = <Notice state={sessions} source="거래일 대조" />

  if (!changes.length && !missing.length)
    return (
      <>
        {status}
        <small>원주가에서는 주식 분할과 배당락에 따른 가격 변화도 수익률에 포함돼요.</small>
      </>
    )

  return (
    <section aria-label="원주가와 일별 누적 비교" className="basis-comparison">
      <div className="row wrap">
        <small>구간 전체</small>
        <span>
          원주가 단순 비교 <b className={tone(rawRate)}>{percent(rawRate)}</b>
        </span>
        <span>
          일별 누적 <b className={tone(report?.rate ?? 0)}>{report ? percent(report.rate) : '—'}</b>
        </span>
        {!!changes.length && report?.path && (
          <Button
            size="sm"
            variant="secondary"
            className="push"
            icon="chart"
            aria-expanded={expanded}
            onClick={() => setExpanded((v) => !v)}
          >
            {expanded ? '비교 그래프 접기' : '비교 그래프'}
          </Button>
        )}
      </div>
      {status}
      {!!changes.length && report?.path && expanded && (
        <Suspense fallback={<small role="status">기준가 비교 그래프를 준비하고 있어요.</small>}>
          <BasisChart
            key={report.path.bars.length}
            stock={stock}
            path={report.path}
            focus={focus}
            jump={jump}
          />
        </Suspense>
      )}
      {!!changes.length && (
        <details className="basis-alert" open={focus != null && missing.length > 0}>
          <summary>등락 기준가와 직전 일봉 종가가 다른 날 {number(changes.length)}개</summary>
          {changes.map((r) => (
            <div key={r.time} className="row wrap">
              <Button
                variant="secondary"
                size="sm"
                icon="chart"
                aria-label={day(r.time) + ' 등락 기준가 변경일로 이동'}
                onClick={() => jump(r.time)}
              >
                {day(r.time)}
              </Button>
              <span>
                직전 일봉 종가 {won(r.previous)} → 등락 기준가 {won(r.base)}
              </span>
            </div>
          ))}
          <small>주식 분할·병합이나 거래 공백 등이 있었는지 공시를 확인하세요.</small>
        </details>
      )}
      {missing.map(([label, dates]) => (
        <details className="basis-alert" key={label}>
          <summary>
            {label} {number(dates.length)}일 · 일별 누적 계산 보류
          </summary>
          <small>{dates.map(day).join(' · ')}</small>
        </details>
      ))}
      <small>
        통계와 백테스트는 원주가를 사용해요. 일별 누적은 첫 시가부터 첫 종가까지의 변화와 이후
        매일의 기준가 대비 종가 변화를 이어 계산해요. 현금배당은 더하지 않아요.
      </small>
    </section>
  )
}
