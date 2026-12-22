import { useState } from 'react'
import type { Output, Task } from './research.ts'
import type { Plan, Simulation } from './simulate.ts'
import type { Fill } from '../backtest.ts'
import { findListing } from '../../../market/catalog.ts'
import { day, clock, percent, won, tone } from '../../../market/format.ts'
import { Button, Table, Trend } from '@/ui'
import { Metrics } from '../Metrics.tsx'

const pct = (v: number | null) => (v == null ? '—' : percent(v))
const num = (v: number | null) =>
  v == null ? '—' : v.toLocaleString('ko-KR', { maximumFractionDigits: 3 })
const name = (code: string) => findListing(code)?.name ?? code
type Props = {
  output: Output
  task: Task
  code: string
  apply: (p: Plan) => void
  mark: (fills: Fill[]) => void
}
export function Results({
  output: { title, rows, warnings, result },
  task,
  code,
  apply,
  mark,
}: Props) {
  const [count, setCount] = useState(100)
  return (
    <section className="form-stack lab-results">
      <h3>{title}</h3>
      {warnings.length > 0 && (
        <details>
          <summary>자료 경고와 제외 사유 · {warnings.length}건</summary>
          {warnings.slice(0, count).map((w, i) => (
            <p key={i}>{w}</p>
          ))}
          {warnings.length > count && (
            <Button onClick={() => setCount(count + 100)}>더 보기</Button>
          )}
        </details>
      )}
      {result && <Performance result={result} code={code} mark={mark} />}
      {!!rows.length && (
        <>
          {task === '최적화' && <b>학습 구간 순위</b>}
          <div className="lab-table">
            <Table variant="sticky">
              <thead>
                <tr>
                  {['대상', '수익률', 'MDD', '승률', '청산', '샤프', '수익 팩터', ''].map((k) => (
                    <th key={k}>{k}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.slice(0, count).map(({ label, stats: s, plan, code }, i) => (
                  <tr key={i}>
                    <td>{code ? name(code) : label}</td>
                    <td className={tone(s.profit)}>{pct(s.profit)}</td>
                    <td>{pct(s.drawdown)}</td>
                    <td>{s.winRate == null ? '—' : num(s.winRate) + '%'}</td>
                    <td>{s.closed}</td>
                    <td>{num(s.sharpe)}</td>
                    <td>{num(s.factor)}</td>
                    <td>{plan && <Button onClick={() => apply(plan)}>조건 적용</Button>}</td>
                  </tr>
                ))}
              </tbody>
            </Table>
          </div>
          {rows.length > count && (
            <Button onClick={() => setCount(count + 100)}>100건 더 보기</Button>
          )}
        </>
      )}
    </section>
  )
}
function Performance({
  result: r,
  code,
  mark,
}: {
  result: Simulation
  code: string
  mark: Props['mark']
}) {
  const [count, setCount] = useState(100)
  const s = r.stats
  const fills = r.fills.filter((f) => f.code === code)
  return (
    <>
      <div className="row wrap">
        <b>
          {day(r.start)} – {day(r.times.at(-1)!)}
        </b>
        <small>
          <b style={{ color: 'var(--accent)' }}>전략</b> · 단순 보유 {percent(r.benchmark.profit)} /
          MDD {percent(r.benchmark.drawdown)}
        </small>
      </div>
      {r.ruined && <p role="alert">순자산이 0 이하가 되어 거래를 중단했습니다.</p>}
      <div className="analysis-trend">
        <Trend
          label="전략과 균등 단순 보유"
          lines={[
            { values: r.hold, color: 'var(--muted)' },
            { values: r.curve, color: 'var(--accent)' },
          ]}
        />
      </div>
      <Metrics
        rows={[
          ['최종 평가액', won(s.balance)],
          ['수익률', pct(s.profit), tone(s.profit)],
          ['최대 낙폭', pct(s.drawdown)],
          ['CAGR', pct(s.cagr)],
          ['승률', s.winRate == null ? '—' : num(s.winRate) + '%'],
          ['손익비', num(s.payoff)],
          ['수익 팩터', num(s.factor)],
          ['평균 보유일', num(s.averageDays)],
          ['샤프', num(s.sharpe)],
          ['소르티노', num(s.sortino)],
          ['최대 연속 손실', String(s.maxLosses)],
          ['청산 횟수', String(s.closed)],
          ['실현 매매손익', won(s.realized)],
          ['배당 현금흐름', won(r.dividends)],
          ['차입 비용', won(r.financing)],
          ['수수료·세금', won(r.fills.reduce((a, f) => a + f.fees, 0))],
        ]}
      />
      <small>
        청산 체결별 손익은 평균단가와 매매비용 기준입니다. 샤프·소르티노는 무위험수익률 0%,{' '}
        {r.periods === 252 ? '일' : r.periods === 52 ? '주' : '월'}별 마감 수익률 기준 연{' '}
        {r.periods}회로 환산합니다. 단순 보유는 종목별 초기 균등 매수 후 종가 평가입니다.
      </small>
      <details>
        <summary>연도별·월별 수익률</summary>
        <div className="lab-table">
          <Table variant="sticky">
            <thead>
              <tr>
                <th>연도</th>
                {Array.from({ length: 12 }, (_, i) => (
                  <th key={i}>{i + 1}월</th>
                ))}
                <th>연간</th>
              </tr>
            </thead>
            <tbody>
              {Object.entries(s.years).map(([year, value]) => (
                <tr key={year}>
                  <td>{year}</td>
                  {Array.from({ length: 12 }, (_, i) => {
                    const v = s.months[year + '.' + String(i + 1).padStart(2, '0')]
                    return (
                      <td key={i} className={tone((v ?? 1) - 1)}>
                        {v == null ? '—' : pct((v - 1) * 100)}
                      </td>
                    )
                  })}
                  <td>{pct((value - 1) * 100)}</td>
                </tr>
              ))}
            </tbody>
          </Table>
        </div>
      </details>
      {!!r.positions.length && (
        <details>
          <summary>미청산 포지션 · {r.positions.length}개</summary>
          {r.positions.map((p) => (
            <p key={p.code}>
              {name(p.code)} · {num(p.qty)}주 · 평단 {won(p.avg)} · 평가가 {won(p.mark)}
            </p>
          ))}
        </details>
      )}
      <details>
        <summary>거래별 실현 손익 · 체결 {r.fills.length}건</summary>
        <div className="lab-table">
          <Table variant="sticky">
            <thead>
              <tr>
                {['날짜', '종목', '주문', '사유', '가격', '수량', '비용', '실현 손익'].map((k) => (
                  <th key={k}>{k}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {r.fills.slice(0, count).map((f, i) => (
                <tr key={i}>
                  <td>
                    {day(f.time)} {clock(f.time)}
                  </td>
                  <td>{name(f.code)}</td>
                  <td>{f.side === 'buy' ? '매수' : '매도'}</td>
                  <td>{f.reason}</td>
                  <td>{num(f.price)}</td>
                  <td>{num(f.qty)}</td>
                  <td>{won(f.fees)}</td>
                  <td className={tone(f.pnl ?? 0)}>{f.pnl == null ? '—' : won(f.pnl)}</td>
                </tr>
              ))}
            </tbody>
          </Table>
        </div>
        {count < r.fills.length && (
          <Button onClick={() => setCount(count + 100)}>100건 더 보기</Button>
        )}
      </details>
      <Button
        disabled={!fills.length}
        onClick={() => mark(fills.map(({ time, price, side }) => ({ time, price, side })))}
      >
        {name(code)} 체결 {fills.length}건 차트에 표시
      </Button>
    </>
  )
}
