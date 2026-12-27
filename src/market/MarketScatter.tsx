import { useState, type KeyboardEvent } from 'react'
import { Button, IconButton, Select } from '@/ui'
import { compactWon, day, number, won } from './format.ts'
import type { Baseline } from './marketBaseline.ts'
import { valueAxis } from './valueAxis.ts'

const ticks = [0, 25, 50, 75, 100] as const
const share = (v: number) => v.toFixed(1) + '%'

export function MarketScatter({ data, open }: { data: Baseline; open: (time: number) => void }) {
  const { points, n, amount, advance } = data
  const [index, setIndex] = useState(n)
  const selected = points[index]!
  const axis = valueAxis([1, ...points.map((p) => p.amount)])
  const y = (value: number) => axis.y(value) + '%'
  function move(e: KeyboardEvent<HTMLButtonElement>) {
    let next = index
    if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') next--
    else if (e.key === 'ArrowRight' || e.key === 'ArrowUp') next++
    else if (e.key === 'Home') next = 0
    else if (e.key === 'End') next = n
    else return
    e.preventDefault()
    if (next >= 0 && next <= n) {
      setIndex(next)
      const dots = e.currentTarget.parentElement?.querySelectorAll('button')
      dots?.[next]?.focus({ preventScroll: true })
    }
  }
  return (
    <section aria-label="상승 종목 비율과 거래대금 분포" className="baseline-scatter">
      <div className="row wrap">
        <b>거래대금 ↑</b>
        <small className="push">점선은 직전 {n}거래일 평균이에요.</small>
      </div>
      <div className="scatter-plane" role="group" aria-label="거래일별 관측값">
        {ticks.map((v) => (
          <i key={v} className="scatter-scale-x" aria-hidden="true" style={{ left: v + '%' }}>
            <span>{v}%</span>
          </i>
        ))}
        {axis.ticks.map((v) => (
          <i key={v} className="scatter-scale-y" aria-hidden="true" style={{ top: y(v) }}>
            <span>{compactWon(v)}</span>
          </i>
        ))}
        <i aria-hidden="true" className="scatter-average-x" style={{ left: advance.mean + '%' }} />
        <i aria-hidden="true" className="scatter-average-y" style={{ top: y(amount.mean) }} />
        {points.map((p, i) => {
          const label =
            day(p.time) + ' · 상승 비율 ' + share(p.advance) + ' · 거래대금 ' + compactWon(p.amount)
          return (
            <Button
              key={p.time}
              tabIndex={i === index ? 0 : -1}
              className={'scatter-day' + (i === n ? ' anchor' : '')}
              style={{ left: p.advance + '%', top: y(p.amount) }}
              aria-label={label}
              title={label}
              aria-pressed={i === index}
              onClick={() => setIndex(i)}
              onKeyDown={move}
            />
          )
        })}
      </div>
      <div className="row wrap scatter-key">
        <span>기준일</span>
        <span>선택일</span>
        <b className="push">상승 종목 비율 →</b>
      </div>
      <div className="scatter-readout">
        <div className="row wrap">
          <div className="row">
            <IconButton
              icon="forward"
              className="back"
              label="분포의 이전 거래일"
              disabled={index === 0}
              onClick={() => setIndex(index - 1)}
            />
            <Select
              aria-label="분포에서 선택한 날짜"
              variant="compact"
              value={index}
              onChange={(e) => setIndex(+e.target.value)}
            >
              {points
                .map((p, i) => (
                  <option key={p.time} value={i}>
                    {day(p.time)}
                    {i === n ? ' 기준일' : ''}
                  </option>
                ))
                .reverse()}
            </Select>
            <IconButton
              icon="forward"
              label="분포의 다음 거래일"
              disabled={index === n}
              onClick={() => setIndex(index + 1)}
            />
          </div>
          <Button
            className="push"
            size="sm"
            variant="secondary"
            disabled={index === n}
            onClick={() => open(selected.time)}
          >
            선택일 종목 보기
          </Button>
        </div>
        <div className="row wrap" aria-live="polite">
          <strong>상승 비율 {share(selected.advance)}</strong>
          <span>
            상승 {number(selected.up)} · 보합 {number(selected.flat)} · 하락 {number(selected.down)}
          </span>
          <strong title={won(selected.amount)}>거래대금 {compactWon(selected.amount)}</strong>
        </div>
      </div>
    </section>
  )
}
