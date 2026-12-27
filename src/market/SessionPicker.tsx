import { useMemo, useState } from 'react'
import { Button, IconButton, Input } from '@/ui'
import { currentPeriod } from './connectionState.ts'
import { day } from './format.ts'
import { resource } from './resource.ts'
import { loadSessions, tradingDates } from './sessions.ts'
import { useResource } from './useData.ts'

const calendar = resource(loadSessions)
const iso = (time: number) => day(time).replaceAll('.', '-')

export function SessionPicker({ time, select }: { time: number; select: (t: number) => void }) {
  const period = currentPeriod()
  const [value, setValue] = useState(iso(time))
  const { data, error, retry } = useResource(calendar, true)
  const dates = useMemo(() => tradingDates(data ?? [], period), [period, data])
  const index = dates.indexOf(time)
  const previous = dates[index - 1]
  const next = index >= 0 ? dates[index + 1] : undefined
  const invalid = value !== iso(time)
  return (
    <div className="session-picker push">
      <div className="row">
        <IconButton
          icon="forward"
          className="previous-day"
          label="이전 거래일"
          disabled={!previous}
          onClick={() => previous && select(previous)}
        />
        <Input
          type="date"
          aria-label="시장 기준일"
          value={value}
          min={iso(period.oldest)}
          max={iso(period.latest)}
          disabled={!data}
          onChange={(e) => {
            const date = e.target.value
            const t = Date.parse(date)
            setValue(date)
            if (dates.includes(t)) select(t)
          }}
        />
        <IconButton
          icon="forward"
          label="다음 거래일"
          disabled={!next}
          onClick={() => next && select(next)}
        />
        {time !== period.latest && (
          <Button size="sm" onClick={() => select(period.latest)}>
            최신일
          </Button>
        )}
      </div>
      {invalid && (
        <div role="status">
          저장된 거래일이 없어 {day(time)} 기준을 유지해요.{' '}
          <Button size="sm" onClick={() => setValue(iso(time))}>
            입력 취소
          </Button>
        </div>
      )}
      {error && (
        <small role="alert">
          {error}{' '}
          <Button size="sm" onClick={retry}>
            거래일 다시 조회
          </Button>
        </small>
      )}
    </div>
  )
}
