import { useState } from 'react'
import { Button, Slider, Table } from '@/ui'
import { day, number, percent, tone, won } from '../market/format.ts'
import type { BriefMarket } from './companyBrief.ts'

function MonthLine({ trend }: { trend: NonNullable<BriefMarket['trend']> }) {
  const [index, setIndex] = useState(trend.length - 1)
  const selected = trend[index]!
  const values = trend.map((p) => p.value)
  const first = trend[0]!,
    last = trend.at(-1)!
  const min = Math.min(...values),
    max = Math.max(...values)
  const y = (v: number) => (max === min ? 45 : 6 + ((max - v) * 78) / (max - min))
  const path = values.map((v, i) => (i === 0 ? 'M' : 'L') + i * 15 + ',' + y(v)).join(' ')
  const low = trend[values.indexOf(min)]!,
    high = trend[values.indexOf(max)]!
  return (
    <div className="company-line">
      <div className="row wrap">
        <b>20거래일 누적 등락률</b>
        <span className="push">{day(selected.time).slice(5)}까지</span>
        <strong className={tone(selected.value)}>{percent(selected.value)}</strong>
      </div>
      <div className="company-line-plot">
        <svg
          viewBox="-3 0 306 90"
          preserveAspectRatio="none"
          role="img"
          aria-label={
            day(first.time) + '부터 ' + day(last.time) + '까지 누적 등락률 ' + percent(last.value)
          }
        >
          <path d={path + ' V' + y(0) + ' H0 Z'} fill="var(--accent)" fillOpacity="0.13" />
          <line x1="0" x2="300" y1={y(0)} y2={y(0)} stroke="var(--muted)" strokeDasharray="4 3" />
          <path
            d={path}
            fill="none"
            stroke="var(--accent)"
            strokeWidth="2"
            strokeLinejoin="round"
            vectorEffect="non-scaling-stroke"
          />
          <circle cx="300" cy={y(last.value)} r="3" fill="var(--accent)" />
          {index !== trend.length - 1 && (
            <g>
              <line
                x1={index * 15}
                x2={index * 15}
                y1={0}
                y2={90}
                stroke="var(--dim)"
                vectorEffect="non-scaling-stroke"
              />
              <circle cx={index * 15} cy={y(selected.value)} r="3" fill="var(--text)" />
            </g>
          )}
        </svg>
        <Slider
          min={0}
          max={trend.length - 1}
          value={index}
          aria-label="종목 요약 누적 등락률 날짜"
          aria-valuetext={
            day(first.time) + '부터 ' + day(selected.time) + '까지 ' + percent(selected.value)
          }
          title="드래그하거나 화살표 키로 누적 등락률을 확인하세요."
          onChange={(e) => setIndex(Number(e.target.value))}
        />
      </div>
      <small className="row wrap">
        {day(first.time)} · 0%{' '}
        <Button
          size="sm"
          className="push"
          aria-label="종목 요약 기준일로"
          title="마지막 거래일로 이동"
          onClick={() => setIndex(trend.length - 1)}
        >
          {day(last.time)}
        </Button>
      </small>
      <div className="row wrap">
        <Button
          size="sm"
          title="최저 누적 등락률 날짜로 이동"
          onClick={() => setIndex(values.indexOf(min))}
        >
          최저 {day(low.time).slice(5)} <b>{percent(min)}</b>
        </Button>
        <Button
          className="push"
          size="sm"
          title="최고 누적 등락률 날짜로 이동"
          onClick={() => setIndex(values.indexOf(max))}
        >
          최고 {day(high.time).slice(5)} <b>{percent(max)}</b>
        </Button>
      </div>
    </div>
  )
}

export function BriefPerformance({ data, market }: { data: BriefMarket; market: string }) {
  const { trend, rebase } = data
  return (
    <section className="company-compare" aria-label="시장 대비 등락률">
      <h3>{data.heading ?? market + ' 중앙값과 비교'}</h3>
      <div className="company-compare-body">
        {trend ? (
          <MonthLine trend={trend} />
        ) : (
          <p>20거래일 전부터 매일 거래한 기록이 있어야 추이를 그릴 수 있어요.</p>
        )}
        <Table aria-label="기간별 종목과 시장 중앙값 차이">
          <thead>
            <tr>
              <th scope="col">거래일</th>
              <th scope="col">종목</th>
              <th scope="col">중앙값</th>
              <th scope="col">차이</th>
              <th scope="col">표본</th>
            </tr>
          </thead>
          <tbody>
            {data.rows.map((r) => (
              <tr key={r.n}>
                <th scope="row">{r.n}일</th>
                <td className={tone(r.rate)}>{percent(r.rate)}</td>
                <td>{percent(r.median)}</td>
                <td className={tone(r.gap)}>
                  {Number.isFinite(r.gap) ? percent(r.gap) + 'p' : '—'}
                </td>
                <td>{number(r.count)}개</td>
              </tr>
            ))}
          </tbody>
        </Table>
      </div>
      <small>
        하루는 공표 등락률, 나머지는 일별 등락 기준가를 반영한 누적값이에요. 표본은 기간마다 비교
        가능한 {market} 종목 수예요. 현금배당은 제외해요.
      </small>
      {rebase && (
        <small className="company-change">
          {day(rebase.time)} 기준가 변경 · 이전 종가 {won(rebase.previous)} → 기준가{' '}
          {won(rebase.base)}. 원주가로 계산한 변화와 다를 수 있어요.
        </small>
      )}
    </section>
  )
}
