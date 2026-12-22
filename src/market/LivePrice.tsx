import { Button } from '@/ui'
import { quotedAt, usePrice } from './realtime.ts'
import { clock, dateTime, won } from './format.ts'
import { calendar, sessionRefreshTime } from './session.ts'
import { today } from './connectionState.ts'
import { tradingDay } from './series.ts'

export type CandleStatus = {
  loading: boolean
  updatedAt?: number
  requestedAt?: number
  error?: string
}
type Candle = CandleStatus & { last: number; minute: boolean; current: boolean; toss: boolean }

function CandleTime({ candle, trade }: { candle: Candle; trade?: string | null }) {
  const { minute, last, toss, current, updatedAt, requestedAt, loading, error } = candle
  const tick = trade ? Date.parse(trade) : Number.NaN
  const delayed =
    current &&
    tradingDay(tick) === today &&
    requestedAt != null &&
    requestedAt < sessionRefreshTime(tick, calendar.read().data?.today)
  const status = error ? '갱신 실패' : loading ? '갱신 중…' : delayed ? '갱신 대기' : ''
  const label = minute ? '완성 1분봉' : toss ? '통합 일봉' : 'KRX 종가'
  const at = dateTime(last, minute ? '1분' : '일')
  const checked = updatedAt != null ? dateTime(updatedAt, '1분') : ''
  return (
    <span
      className="candle-time"
      title={
        (minute ? '마지막 완성 1분봉 시작 ' : '마지막 거래일 ') +
        at +
        (checked ? ' · 차트 갱신 ' + checked : '')
      }
    >
      {label} {at.slice(5)}
      {current && !minute && updatedAt != null && ' · ' + clock(updatedAt) + ' 조회'}
      {status && <strong>{status}</strong>}
    </span>
  )
}

export function LivePrice({ code, candle }: { code: string; candle?: Candle }) {
  const { data, error, state, retry } = usePrice(code)
  const connected = state === 'ready'
  const hint =
    error ||
    (connected
      ? '실시간 체결 구독 중'
      : state === 'pending'
        ? '실시간 연결 중'
        : '스트림 대기 · 15초마다 시세 조회')
  return (
    <>
      {candle && <CandleTime candle={candle} trade={data?.timestamp} />}
      <Button
        className="live-price"
        title={hint + ' · 클릭해 현재가 다시 조회'}
        onClick={() => void retry()}
        aria-label="토스증권 최근 체결가 새로고침"
        aria-description={
          data
            ? quotedAt(data.timestamp) +
              ' 체결 ' +
              (Number(data.lastPrice) > 0 ? won(Number(data.lastPrice)) : '—')
            : hint
        }
      >
        <i data-active={connected && !error} />
        {data ? (
          <>
            통합 체결 <b>{Number(data.lastPrice) > 0 ? won(Number(data.lastPrice)) : '—'}</b>{' '}
            {quotedAt(data.timestamp)}
          </>
        ) : error ? (
          '현재가 조회 실패 · 재시도'
        ) : (
          '통합 시세 조회 중…'
        )}
      </Button>
    </>
  )
}
