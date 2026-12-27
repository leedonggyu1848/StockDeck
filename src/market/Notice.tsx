import { Button } from '@/ui'
import { day } from './format.ts'
import type { MarketContext } from './context.ts'
import type { Cached } from './api.ts'

type Load = { data?: object; error?: string; retry: () => void }

function cached(value: object): value is Cached<unknown> {
  return 'warning' in value && 'updated' in value
}

export function Notice({ state, source = 'OpenDART' }: { state: Load; source?: string }) {
  if (state.error)
    return (
      <p role="alert">
        {source} · {state.error} <Button onClick={state.retry}>다시 시도</Button>
      </p>
    )
  if (!state.data) return <p role="status">{source}에서 조회 중…</p>
  if (cached(state.data) && state.data.warning)
    return (
      <p role="status">
        {source} · {state.data.warning} {day(state.data.updated * 1000)}에 저장한 자료예요.
      </p>
    )
  return null
}

export function HistoryGap({
  data,
  period = 60,
}: {
  data?: Pick<MarketContext, 'days' | 'missingWeekday'>
  period?: number
}) {
  if (!data?.missingWeekday || data.days.length > period) return null
  return (
    <small role="status" className="history-gap">
      {day(data.missingWeekday)} 조회 기록이 없어 이후 {data.days.length}거래일만 비교해요. 데이터
      관리에서 해당 기간을 갱신하세요.
    </small>
  )
}
