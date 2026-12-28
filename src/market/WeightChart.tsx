import { useMemo, useState } from 'react'
import { Button, Segmented } from '@/ui'
import { day, number, tone } from './format.ts'
import { impactText } from './impactReading.ts'
import { PeriodPlot } from './PeriodPlot.tsx'
import type { WeightDay, WeightSeries } from './weightHistory.ts'

type Props = {
  series: WeightSeries
  time: number
  pinned: boolean
  choose: (t: number | null, pin: boolean) => void
  open: (row: WeightDay) => void
}

const modes = ['하루 등락률', '누적 등락률'] as const
export function WeightChart({ series, time, pinned, choose, open }: Props) {
  const [mode, setMode] = useState<(typeof modes)[number]>('하루 등락률')
  const cumulative = mode === '누적 등락률'
  const { rows, dates, base } = series
  const { lines, times } = useMemo(
    () => ({
      times: cumulative ? dates : dates.slice(1),
      lines: [
        {
          id: 'weighted',
          label: '시총 가중',
          color: 'var(--accent)',
          values: cumulative
            ? [0, ...rows.map((r) => r.totalWeighted)]
            : rows.map((r) => r.weighted),
        },
        {
          id: 'equal',
          label: '단순 평균',
          color: 'var(--mint)',
          dashed: true,
          values: cumulative ? [0, ...rows.map((r) => r.totalEqual)] : rows.map((r) => r.equal),
        },
      ],
    }),
    [rows, dates, cumulative],
  )
  const current = rows.find((r) => r.time === time)
  const gap = current ? (cumulative ? current.totalGap : current.gap) : 0
  const index = times.indexOf(time)
  return (
    <>
      <div className="row wrap weight-chart-tools">
        <Segmented
          label="평균 그래프"
          options={modes}
          value={mode}
          onChange={(v) => {
            setMode(v)
            if (time === base) choose(null, false)
          }}
        />
        <small>
          {cumulative ? day(base) + ' 종가부터 매일 평균을 복리로 누적' : '각 거래일의 등락률'}
        </small>
        {pinned ? (
          <Button size="sm" className="push" onClick={() => choose(null, false)}>
            고정 해제
          </Button>
        ) : (
          <small className="push">그래프를 눌러 날짜 고정</small>
        )}
      </div>
      <div className="row wrap weight-values" aria-live="polite">
        <b>{day(time)}</b>
        {lines.map((line) => (
          <span key={line.id}>
            <i aria-hidden="true" className={line.id} />
            {line.label} <b>{impactText(line.values[index]!, '%', 2)}</b>
          </span>
        ))}
        <span>
          차이 <b className={tone(gap)}>{impactText(gap, '%p', 2)}</b>
        </span>
      </div>
      {times.length > 1 && (
        <PeriodPlot
          title="시장 평균 날짜"
          times={times}
          lines={lines}
          gap={false}
          index={index}
          pinned={pinned}
          select={(i, pin) => choose(i === null ? null : times[i]!, pin)}
        />
      )}
      {current ? (
        <div className="row wrap weight-compare">
          <small>
            {day(current.time)} · 상승 {number(current.up)} · 보합{' '}
            {number(current.count - current.up - current.down)} · 하락 {number(current.down)}
          </small>
          <Button
            size="sm"
            variant="secondary"
            className="push"
            aria-haspopup="dialog"
            onClick={() => open(current)}
          >
            이날의 기여도
          </Button>
        </div>
      ) : (
        <small>누적 비교를 시작하는 날이에요. 다음 거래일부터 기여도를 볼 수 있어요.</small>
      )}
    </>
  )
}
