import { useMemo, useState } from 'react'
import { Button, Table } from '@/ui'
import { today, resource } from './data.ts'
import { useResource } from './useData.ts'
import { coverage, loadSessions, recentSessions } from './sessions.ts'
import { day, clock, number } from './format.ts'

export function Coverage({ running }: { running: boolean }) {
  const [time, setTime] = useState<number | null>(null)
  const source = useMemo(() => resource(loadSessions), [])
  const { data, error, retry } = useResource(source, true)
  if (error)
    return (
      <small role="alert">
        {error}
        <Button onClick={retry}>수집 기록 다시 조회</Button>
      </small>
    )
  if (!data) return <small>수집 기록 조회 중…</small>
  const recent = recentSessions(data, today)
  const selected = recent.find((item) => item.time === time) ?? recent.at(-1)!
  const checked = selected.session?.checked
  return (
    <section className="market-coverage" aria-label="시세 수집 기록">
      <div className="row wrap">
        <b>최근 평일 조회 결과</b>
        {running && (
          <Button className="push" size="sm" onClick={retry}>
            수집 기록 갱신
          </Button>
        )}
      </div>
      <div className="coverage-days">
        {recent.map(({ time: t, session }) => (
          <Button key={t} aria-pressed={t === selected.time} onClick={() => setTime(t)}>
            <small>{day(t).slice(5)}</small>
            <b>{!session ? '미확인' : session.count ? number(session.count) + '개' : '0건'}</b>
          </Button>
        ))}
      </div>
      <small>
        {day(selected.time)} ·{' '}
        {checked
          ? day(checked) + ' ' + clock(checked) + ' 확인 (한국 시간)'
          : '아직 조회 기록이 없어요.'}
      </small>
      {recent.some((v) => v.session?.count === 0) && (
        <small>
          0건은 휴장 또는 아직 공개되지 않은 날짜예요. 다음 영업일 오후 1시 이후에 시세 갱신으로
          다시 확인하세요.
        </small>
      )}
      <details>
        <summary>연도별 저장 내역</summary>
        <Table variant="compact" aria-label="연도별 시세 수집 기록">
          <thead>
            <tr>
              <th>연도</th>
              <th>거래일</th>
              <th>0건인 날</th>
              <th>저장 시세</th>
            </tr>
          </thead>
          <tbody>
            {coverage(data).map(([year, values]) => (
              <tr key={year}>
                <td>{year}</td>
                <td>{number(values.active)}일</td>
                <td>{number(values.empty)}일</td>
                <td>{number(values.rows)}건</td>
              </tr>
            ))}
          </tbody>
        </Table>
      </details>
    </section>
  )
}
