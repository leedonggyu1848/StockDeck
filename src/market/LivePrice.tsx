import { Button } from '@/ui'
import { quotedAt, usePrice } from './realtime.ts'
import { won } from './format.ts'

export function LivePrice({ code }: { code: string }) {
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
    <Button
      className="live-price"
      title={hint + ' · 클릭해 현재가 다시 조회'}
      onClick={() => void retry()}
      aria-label="토스증권 최근 체결가 새로고침"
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
  )
}
