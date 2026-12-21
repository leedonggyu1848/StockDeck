import { day } from './format.ts'
import type { StockData } from './useData.ts'

type Load = Pick<StockData[keyof StockData], 'data' | 'error' | 'retry'>

export function Notice({ state, source = 'OpenDART' }: { state: Load; source?: string }) {
  if (state.error)
    return (
      <p role="alert">
        {source} · {state.error} <button onClick={state.retry}>다시 시도</button>
      </p>
    )
  if (!state.data) return <p role="status">{source}에서 조회 중…</p>
  if ('warning' in state.data && state.data.warning)
    return (
      <p role="status">
        {source} · {state.data.warning} {day(state.data.updated * 1000)}에 저장한 자료예요.
      </p>
    )
  return null
}
