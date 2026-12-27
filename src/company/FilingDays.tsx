import { useVisitState } from './visits.tsx'
import { Button, IconButton } from '@/ui'
import { movePoint } from '../ui/movePoint.ts'
import { day, number, percent, tone, won } from '../market/format.ts'
import type { EventMetric, FilingEvent } from './filingPrices.ts'
import './filingDays.css'

type Props = {
  event: FilingEvent
  metric: EventMetric
  openChart: (time: number) => void
}
const relative = (offset: number) =>
  offset === 0 ? '첫날' : Math.abs(offset) + '일 ' + (offset < 0 ? '전' : '뒤')

export function FilingDays({ event, metric, openChart }: Props) {
  const { days } = event
  const [choice, setChoice] = useVisitState('eventDay', null)
  const chosen = choice?.time === event.time && choice.column === metric.label
  const current =
    days.find((d) =>
      chosen ? d.offset === choice.offset : d.point.time === metric.through?.time,
    ) ?? days.find((d) => d.offset === 0)!
  const { bar, time, rate } = current.point
  const index = days.indexOf(current)
  const extent = Math.ceil(
    Math.max(1, ...days.map((d) => (Number.isFinite(d.point.rate) ? Math.abs(d.point.rate) : 0))),
  )
  const select = (i: number) =>
    setChoice({ time: event.time, column: metric.label, offset: days[i]!.offset })
  return (
    <section className="event-history" aria-label="공시 전후 일별 등락률">
      <div className="row wrap">
        <b>일별 등락률</b>
        <small>
          범위 ±{extent}% {metric.from && ' · 배경은 선택한 기간'}
          {days.some((d) => !Number.isFinite(d.point.rate)) && ' · ×는 자료 부족'}
        </small>
        <div className="row push">
          <IconButton
            icon="forward"
            className="event-back"
            size={14}
            label="공시 전후 이전 거래일"
            disabled={!index}
            onClick={() => select(index - 1)}
          />
          <b>{relative(current.offset)}</b>
          <IconButton
            icon="forward"
            size={14}
            label="공시 전후 다음 거래일"
            disabled={index === days.length - 1}
            onClick={() => select(index + 1)}
          />
        </div>
      </div>
      <div className="event-graph" role="group" aria-label="접수 첫날 기준 5일 전부터 20일 뒤까지">
        {days.map(({ offset: o, point }, i) => {
          const change = point.rate
          const value = Number.isFinite(change)
            ? percent(change)
            : point.bar
              ? '기준가 없음'
              : '거래 일봉 없음'
          const label = relative(o) + ' · ' + day(point.time) + ' · ' + value
          const selected =
            metric.from &&
            metric.through &&
            point.time > metric.from.time &&
            point.time <= metric.through.time
          return (
            <Button
              key={point.time}
              title={label}
              aria-label={label}
              aria-pressed={i === index}
              tabIndex={i === index ? 0 : -1}
              className={(o === 0 ? 'first ' : '') + (selected ? 'inside' : '')}
              style={{ gridColumn: o + 6 }}
              onClick={() => select(i)}
              onKeyDown={(e) => movePoint(e, i, select)}
            >
              {Number.isFinite(change) ? (
                <i
                  className={tone(change)}
                  style={{ height: (Math.abs(change) * 50) / extent + '%' }}
                />
              ) : (
                '×'
              )}
            </Button>
          )
        })}
      </div>
      <div className="event-axis" aria-hidden="true">
        {[-5, 0, 5, 10, 15, 20].map((o) => (
          <span key={o} style={{ gridColumn: o + 6 }}>
            {o === 0 ? '첫날' : o > 0 ? '+' + o : o}
          </span>
        ))}
      </div>
      <div className="row wrap event-readout" aria-live="polite">
        <b>{day(time)}</b>
        {bar ? (
          <>
            <b className={tone(rate)}>{percent(rate)}</b>
            <span>{won(bar.close)}</span>
            <small>거래량 {number(bar.volume)}주</small>
            <Button
              size="sm"
              icon="chart"
              className="push"
              aria-label={relative(current.offset) + ' KRX 차트'}
              onClick={() => openChart(time)}
            >
              KRX 차트
            </Button>
          </>
        ) : (
          <small>거래 일봉 없음</small>
        )}
      </div>
    </section>
  )
}
