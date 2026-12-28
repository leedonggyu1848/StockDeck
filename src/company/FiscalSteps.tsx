import { Segmented, Table } from '@/ui'
import { day, tone } from '../market/format.ts'
import { impactText } from '../market/impactReading.ts'
import { receiptUrl } from '../market/api.ts'
import type { Report } from './earningsComparison.ts'
import { progressDetails, spanLabel, type FiscalProgress } from './fiscalProgress.ts'
import { reportLabels, reportValue, type ReportMetric } from './reportMatrix.ts'
import { useVisitState } from './visits.tsx'

type Props = { data: FiscalProgress; metric: ReportMetric }
type Reading = ReturnType<typeof progressDetails>

const change = (key: ReportMetric, n: number | null, full = false) => {
  if (n == null) return '—'
  if (key === 'margin') return impactText(n, '%p', 2)
  return (n > 0 ? '+' : '') + reportValue(key, n, full)
}

function ReadingCard({ data, metric, reading }: Props & { reading: Reading }) {
  const { result, up, down, count, largest } = reading
  const { year, end } = data
  const peak = largest.length === 1 ? largest[0] : null
  return (
    <section className="fiscal-summary" aria-label="누적 실적 요약" aria-live="polite">
      <div className="row wrap">
        <b>
          {year}년 {spanLabel(end)} · {reportLabels[metric]}
        </b>
        <small>{data.consolidated ? '연결' : '별도'}</small>
        {data.current.total.time && (
          <small className="push">공개 기준 {day(data.current.total.time)}</small>
        )}
      </div>
      <div className="row wrap">
        <strong title={reportValue(metric, result.latest, true)}>
          {reportValue(metric, result.latest)}
        </strong>
        {result.difference != null && (
          <b className={tone(result.difference)} title={change(metric, result.difference, true)}>
            {result.label}
            {metric !== 'margin' && result.difference !== 0
              ? ' · ' + change(metric, result.difference)
              : ''}
          </b>
        )}
      </div>
      <div className="row wrap">
        <span title={reportValue(metric, result.previous, true)}>
          전년 같은 기간 {reportValue(metric, result.previous)}
        </span>
        {result.issue && (
          <small>
            {year}년 {result.issue}
          </small>
        )}
        {result.priorIssue && (
          <small>
            {year - 1}년 {result.priorIssue}
          </small>
        )}
      </div>
      {count > 0 && (
        <div className="row wrap fiscal-caption">
          <span>
            전년 동기와 비교한 {count}개 분기 중 증가 {up} · 감소 {down}
            {up + down < count && ' · 동일 ' + (count - up - down)}
          </span>
          {peak && count > 1 && (
            <span>
              가장 큰 변화는 {peak.quarter}분기{' '}
              <b className={tone(peak.single.difference!)}>
                {change(metric, peak.single.difference)}
              </b>
            </span>
          )}
        </div>
      )}
    </section>
  )
}

function ValueLink({
  row,
  value,
  metric,
  issue,
}: {
  row?: Report
  value: number | null
  metric: ReportMetric
  issue: string
}) {
  const text = reportValue(metric, value)
  if (!row) return <span title={issue}>—</span>
  const title =
    row.year +
    '년 ' +
    row.quarter +
    '분기 ' +
    (row.consolidated ? '연결' : '별도') +
    ' · ' +
    (issue || reportValue(metric, value, true)) +
    ' · 보고서 원문'
  return (
    <a
      href={receiptUrl(row.receipt)}
      target="_blank"
      rel="noopener noreferrer"
      title={title}
      aria-label={title}
    >
      {text} ↗
    </a>
  )
}

export function FiscalSteps({ data, metric }: Props) {
  const [view, setView] = useVisitState('fiscalView', '개별 분기')
  const current = view === '개별 분기'
  const reading = progressDetails(data, metric)
  const steps = reading.rows.map((row) => (current ? row.single : row.cumulative))
  const amounts = steps.map((s) => s.difference ?? 0)
  const low = Math.min(0, ...amounts),
    high = Math.max(0, ...amounts)
  const x = (amount: number) => (low === high ? 50 : (100 * (amount - low)) / (high - low))
  const zero = x(0)
  return (
    <>
      <ReadingCard data={data} metric={metric} reading={reading} />
      <div className="row wrap">
        <Segmented
          label="증감 계산 구간"
          options={['개별 분기', '1분기부터 누적'] as const}
          value={view}
          onChange={setView}
        />
        <small className="push">금액·비율을 누르면 해당 분기 원문이 열려요.</small>
      </div>
      <Table className="fiscal-steps" aria-label={view + ' 전년 동기 비교'}>
        <thead>
          <tr>
            <th scope="col">기간</th>
            <th scope="col">{data.year - 1}년</th>
            <th scope="col">{data.year}년</th>
            <th scope="col">전년 동기와 차이</th>
          </tr>
        </thead>
        <tbody>
          {steps.map(({ difference, latest, previous, priorIssue, issue }, i) => {
            const pair = data.pairs[i]!
            const end = x(difference ?? 0)
            return (
              <tr key={i}>
                <th scope="row">{current ? i + 1 + '분기' : spanLabel(i + 1)}</th>
                <td>
                  <ValueLink
                    row={pair.before.report}
                    metric={metric}
                    value={previous}
                    issue={priorIssue}
                  />
                </td>
                <td>
                  <ValueLink row={pair.part.report} metric={metric} value={latest} issue={issue} />
                </td>
                <td
                  aria-label={
                    difference == null ? issue || priorIssue : change(metric, difference, true)
                  }
                >
                  <div
                    className={'fiscal-diff ' + tone(difference ?? 0)}
                    title={
                      difference == null ? issue || priorIssue : change(metric, difference, true)
                    }
                  >
                    <span aria-hidden="true">
                      <i style={{ left: zero + '%' }} />
                      {difference != null && (
                        <b
                          style={{
                            left: Math.min(zero, end) + '%',
                            width: Math.abs(end - zero) + '%',
                          }}
                        />
                      )}
                    </span>
                    <b>{change(metric, difference)}</b>
                  </div>
                </td>
              </tr>
            )
          })}
        </tbody>
      </Table>
      <small>
        {metric === 'margin'
          ? '누적 영업이익률은 영업이익 합계를 매출 합계로 나눠요. 분기별 이익률 차이는 합산하지 않아요.'
          : current
            ? '각 분기의 독립적인 증감액이에요. 모든 분기 자료가 있으면 증감액의 합이 누적 차이와 같아요.'
            : '각 행은 1분기부터 해당 분기까지의 합계예요. 마지막 행이 위의 누적 차이와 같아요.'}
      </small>
    </>
  )
}
