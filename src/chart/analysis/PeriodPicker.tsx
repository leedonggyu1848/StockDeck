import { Button, Input, FormStack } from '@/ui'
import { useState } from 'react'
import { isIntraday, type Bar, type Interval } from '../../market/series.ts'
import { dateTime } from '../../market/format.ts'
import { periodForDates, type Period } from './stats.ts'

type Props = { bars: readonly Bar[]; interval: Interval; range: Period; apply: (p: Period) => void }
export function PeriodPicker({ bars, interval, range, apply }: Props) {
  const [open, setOpen] = useState(false)
  const [a, b] = range
  const format = (index: number) =>
    dateTime(bars[index]?.time ?? 0, interval)
      .replaceAll('.', '-')
      .replace(' ', 'T')
  const [start, setStart] = useState(format(a))
  const [end, setEnd] = useState(format(b))
  if (!open) return <Button onClick={() => setOpen(true)}>기간 변경</Button>
  const period = periodForDates(bars, interval, start, end)
  const type = isIntraday(interval) ? 'datetime-local' : 'date'
  return (
    <FormStack className="period-picker">
      <div className="row wrap">
        <label className="row">
          시작
          <Input
            type={type}
            aria-label="구간 시작"
            min={format(0)}
            max={format(bars.length - 1)}
            value={start}
            onChange={(e) => setStart(e.target.value)}
          />
        </label>
        <label className="row">
          종료
          <Input
            type={type}
            aria-label="구간 종료"
            min={format(0)}
            max={format(bars.length - 1)}
            value={end}
            onChange={(e) => setEnd(e.target.value)}
          />
        </label>
      </div>
      <div className="row wrap">
        <Button
          onClick={() => {
            setStart(format(0))
            setEnd(format(bars.length - 1))
          }}
        >
          전체 이력
        </Button>
        {period ? (
          <small>{period[1] - period[0] + 1}봉</small>
        ) : (
          <small className="up">조회할 수 있는 봉이 없어요.</small>
        )}
        <Button
          className="push"
          onClick={() => {
            setStart(format(a))
            setEnd(format(b))
            setOpen(false)
          }}
        >
          취소
        </Button>
        <Button
          variant="primary"

          disabled={!period}
          onClick={() => {
            if (period) {
              apply(period)
              setOpen(false)
            }
          }}
        >
          기간 적용
        </Button>
      </div>
      <small>선택한 범위 안에서 봉 시작 시각을 기준으로 집계해요.</small>
    </FormStack>
  )
}
