import { useMemo } from 'react'
import { Button } from '@/ui'
import { api } from './api.ts'
import { clock, day, number } from './format.ts'
import { portalValue } from './quality.ts'
import { resource } from './resource.ts'
import { useResource } from './useData.ts'

type Report = {
  day: number
  checked: number
  stored: number
  portal: number
  equal: number
  different: number
  onlyStored: string[]
  onlyPortal: string[]
  examples: { code: string; field: string; stored: string; portal: string }[]
}

function Comparison({ report }: { report: Report }) {
  const { stored, portal, equal, different, onlyStored, onlyPortal, examples } = report
  const ok = portal > 0 && equal === stored && equal === portal
  return (
    <div className="quality-report">
      <div className="row wrap">
        <b role="status" className={ok ? 'quality-ok' : 'status-error'}>
          {portal === 0
            ? '포털 응답 0건 · 대조 보류'
            : ok
              ? number(equal) + '종목 모두 일치'
              : '차이가 있는 종목 확인'}
        </b>
        <small className="push">
          {day(report.checked)} {clock(report.checked)} 대조
        </small>
      </div>
      <div>
        {day(report.day)} 기준 · 저장 {number(stored)}종목 · 포털 {number(portal)}종목
      </div>
      {!portal ? (
        <small>해당 날짜의 시세가 돌아오지 않았어요. 잠시 후 다시 대조하세요.</small>
      ) : (
        <>
          {!ok && (
            <div>
              일치 {number(equal)}종목 · 값이 다른 종목 {number(different)}개
            </div>
          )}
          {!!examples.length && (
            <details open>
              <summary>값이 다른 항목 예시 · 저장 → 포털</summary>
              {examples.map(({ code, field, stored, portal }) => (
                <div key={code + field}>
                  {code} {field} · {portalValue(field, stored)} → {portalValue(field, portal)}
                </div>
              ))}
            </details>
          )}
          {!!onlyStored.length && (
            <details>
              <summary>저장 자료에만 있는 종목 {number(onlyStored.length)}개</summary>
              {onlyStored.join(' · ')}
            </details>
          )}
          {!!onlyPortal.length && (
            <details>
              <summary>포털에만 있는 종목 {number(onlyPortal.length)}개</summary>
              {onlyPortal.join(' · ')}
            </details>
          )}
          <details>
            <summary>14개 항목과 비교 기준</summary>
            기준일과 종목코드를 맞춘 뒤 종목명, 시장, 시가·고가·저가·종가, 전일 대비, 등락률,
            거래량, 거래대금, 시가총액, 상장주식 수를 비교해요. KOSPI·KOSDAQ 미거래 종목도 포함해요.
          </details>
          {!ok && (
            <small>수집 이후 공표값이 바뀌었을 수 있어요. 저장 자료는 그대로 두었어요.</small>
          )}
        </>
      )}
    </div>
  )
}

export function PortalCheck() {
  const source = useMemo(() => resource(() => api<Report>('market/verify', { method: 'POST' })), [])
  const { data, error, loading, retry } = useResource(source, false)
  return (
    <section className="market-quality portal-check" aria-label="포털 원본 대조">
      <div className="row wrap">
        <Button variant="secondary" disabled={loading} onClick={retry}>
          {loading ? '대조 중…' : data || error ? '원본 다시 대조' : '포털 원본 대조'}
        </Button>
        <small>
          최신 저장일 하루를 공공데이터포털에 다시 요청해요. API 호출량이 차감되며 저장값은
          유지돼요.
        </small>
      </div>
      {loading && <small role="status">금융위원회 주식시세정보를 확인하고 있어요.</small>}
      {error && <small role="alert">{error}</small>}
      {data && !loading && !error && <Comparison report={data} />}
    </section>
  )
}
