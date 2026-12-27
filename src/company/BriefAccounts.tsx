import { useVisitState } from './visits.tsx'
import { Segmented, Table } from '@/ui'
import { receiptUrl } from '../market/api.ts'
import { day, number, tone } from '../market/format.ts'
import type { BriefReports } from './companyBrief.ts'

const modes = ['총액', '매출 100원당'] as const
const fixed = (v: number | null | undefined, unit: string) =>
  v == null || !Number.isFinite(v) ? '—' : v.toFixed(2) + unit
function amount(v: number | null | undefined, sales: number | null | undefined, units: boolean) {
  if (v == null || !Number.isFinite(v)) return '—'
  if (units) return sales != null && sales > 0 ? fixed((v * 100) / sales, '') : '—'
  if (v !== 0 && Math.abs(v) < 0.5) return fixed(v, '')
  return number(v)
}

function Summary({ data }: { data: BriefReports }) {
  const { change, end, net, free } = data
  if (!change && net == null && free == null) return null
  return (
    <div className="company-year-summary">
      {change && (
        <div>
          <b>{end.year - 1}년 대비</b>
          {(
            [
              ['매출', change.sales],
              ['영업이익', change.profit],
              ['영업이익률', change.margin],
            ] as const
          ).map(([key, value]) => (
            <span key={key}>
              {key} <b className={tone(value?.diff ?? 0)}>{value?.label ?? '—'}</b>
            </span>
          ))}
        </div>
      )}
      {(net != null || free != null) && (
        <div>
          <b>{end.year}년 매출 100원당</b>
          <span>
            순이익 <b>{fixed(net, '원')}</b>
          </span>
          <span>
            잉여현금흐름 <b>{fixed(free, '원')}</b>
          </span>
        </div>
      )}
    </div>
  )
}

const totals = ['매출액', '영업이익', '영업이익률', '순이익', '잉여현금흐름'] as const
const perHundred = ['영업이익', '순이익', '영업현금흐름', '유형자산 취득', '잉여현금흐름'] as const

export function BriefAccounts({ data }: { data: BriefReports }) {
  const { end, rows } = data
  const [mode, setMode] = useVisitState('companyBriefUnit', '총액')
  const units = mode === '매출 100원당'
  const columns = units ? perHundred : totals
  const scale = Math.max(0, ...rows.map((r) => r.report?.sales ?? 0))
  return (
    <section className="company-accounts" aria-label="연간 손익과 현금흐름">
      <div className="row wrap">
        <h3>{end.year}년까지의 연간 실적</h3>
        <small>
          {end.consolidated ? '연결' : '별도'} · {units ? '매출 100원 기준 · 단위 원' : '억 원'} ·
          사업연도
        </small>
        <div className="push">
          <Segmented label="실적 표시 단위" options={modes} value={mode} onChange={setMode} />
        </div>
      </div>
      <Summary data={data} />
      <Table aria-label="지난 5개 사업연도 실적">
        <thead>
          <tr>
            <th scope="col">연도</th>
            {columns.map((k) => (
              <th scope="col" key={k}>
                {k}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map(({ year, report: r, mixed, free }) => {
            const income = units
              ? [r?.profit, r?.net, r?.details?.operating, r?.details?.capex, free]
              : [r?.sales, r?.profit, r?.margin, r?.net, free]
            return (
              <tr key={year}>
                <th scope="row">
                  {r ? (
                    <a
                      href={receiptUrl(r.receipt)}
                      title={day(r.time) + ' 공개 기준 · 보고서 열기'}
                      target="_blank"
                      rel="noreferrer"
                    >
                      {year} ↗
                    </a>
                  ) : (
                    year
                  )}
                </th>
                {r ? (
                  income.map((v, i) => {
                    const label =
                      columns[i] === '영업이익률' ? fixed(v, '%') : amount(v, r.sales, units)
                    return (
                      <td
                        key={columns[i]}
                        data-title={columns[i]}
                        className={v != null && v < 0 ? 'down' : ''}
                      >
                        {i === 0 && !units && v != null && v > 0 && scale > 0 && (
                          <i aria-hidden="true" style={{ width: (100 * v) / scale + '%' }} />
                        )}
                        <span>{label}</span>
                      </td>
                    )
                  })
                ) : (
                  <td colSpan={5}>{mixed ? '연결·별도 기준이 달라요.' : '보고서 없음'}</td>
                )}
              </tr>
            )
          })}
        </tbody>
      </Table>
      <small>
        잉여현금흐름은 영업현금흐름에서 유형자산 취득액을 뺀 값이에요.{' '}
        {units
          ? '반올림 전 금액으로 계산해 끝자리가 다를 수 있어요. 매출이 0 이하이면 환산하지 않아요.'
          : '막대 길이는 표시 기간 중 가장 큰 매출액을 기준으로 해요.'}{' '}
        연도를 누르면 보고서가 열려요.
      </small>
    </section>
  )
}
