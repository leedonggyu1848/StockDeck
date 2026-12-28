import { useMemo } from 'react'
import { Button } from '@/ui'
import { api } from './api.ts'
import { day, clock, number } from './format.ts'
import { issueText, qualitySummary, type Quality } from './quality.ts'
import { resource } from './resource.ts'
import { useResource } from './useData.ts'

function QualityReport({ report }: { report: Quality }) {
  const { status, ok, rows, checks } = qualitySummary(report)
  return (
    <div className="quality-report">
      <div className="row wrap">
        <b role="status" className={ok ? 'quality-ok' : 'status-error'}>
          {status}
        </b>
        <small className="push">
          {day(report.checked)} {clock(report.checked)} 검사
        </small>
      </div>
      {report.first != null && report.through != null && (
        <small>
          {day(report.first)} – {day(report.through)} · {number(report.days)}거래일 · 조회 결과
          0건인 날 {number(report.empty)}일
        </small>
      )}
      <dl>
        {rows.map(([name, value], i) => (
          <div key={name}>
            <dt>{name}</dt>
            <dd>
              {(i === 1 || i === 2) && '− '}
              {value}
            </dd>
          </div>
        ))}
      </dl>
      <small>
        미거래 종목과 시가·고가·저가가 모두 없는 종목은 원본에 보관하고 일봉에서 제외해요.
      </small>
      {checks.map((line) => (
        <span key={line}>{line}</span>
      ))}
      {!!report.issues.length && (
        <details>
          <summary>확인이 필요한 날짜</summary>
          {report.issues.map((issue) => (
            <div key={issue.time}>{issueText(issue)}</div>
          ))}
        </details>
      )}
      {!!report.unchecked.length && (
        <details>
          <summary>미확인 평일 보기</summary>
          해당 기간을 포함해 시세를 갱신하면 미확인 날짜를 조회해요.
          <div>{report.unchecked.map(day).join(' · ')}</div>
        </details>
      )}
      {!!report.exclusions.length && (
        <details>
          <summary>시가·고가·저가 미제공 {number(report.noRange)}건 보기</summary>
          {report.exclusions.map((row) => (
            <div key={row.time}>
              {day(row.time)} · {row.codes.join(', ')}
            </div>
          ))}
        </details>
      )}
    </div>
  )
}

export function QualityPanel() {
  const source = useMemo(() => resource(() => api<Quality>('market/quality')), [])
  const { data, error, loading, retry } = useResource(source, false)
  return (
    <section className="market-quality" aria-label="저장 시세 검사">
      <div className="row wrap">
        <Button variant="secondary" disabled={loading} onClick={retry}>
          {loading ? '검사 중…' : error ? '검사 다시 시도' : data ? '다시 검사' : '저장 시세 검사'}
        </Button>
        <small>수집 기록과 원본·패턴용 일봉 건수를 대조해요.</small>
      </div>
      {loading && (
        <small role="status">
          저장된 데이터를 읽고 있어요. 수집 중에는 검사 시작 시점의 자료를 확인해요.
        </small>
      )}
      {error && <small role="alert">{error}</small>}
      {data && !loading && !error && <QualityReport report={data} />}
    </section>
  )
}
