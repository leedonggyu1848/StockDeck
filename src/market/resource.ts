import { message } from './api.ts'

type Load<T> = {
  data?: T
  preview?: T
  error?: string
  loading: boolean
  progress?: string
  version: number
}

// 같은 종목을 바라보는 여러 창의 요청과 결과를 공유한다.
export function resource<T>(
  request: (progress: (label: string, preview?: T) => void, previous?: T) => Promise<T>,
) {
  let state: Load<T> = { loading: false, version: 0 }
  const listeners = new Set<() => void>()
  function change(next: Load<T>) {
    state = next
    for (const fn of listeners) fn()
  }
  function refresh() {
    if (state.loading) return
    const watched = listeners.size > 0
    const version = state.version + 1
    change({ data: state.data, loading: true, version })
    request((progress, preview) => {
      if (watched && !listeners.size) throw Error('조회가 중단됐어요.')
      change({ ...state, progress, preview })
    }, state.data).then(
      (data) => change({ data, loading: false, version }),
      (error) => change({ data: state.data, error: message(error), loading: false, version }),
    )
  }
  return {
    read: () => state,
    load: () => {
      if (state.data === undefined) refresh()
    },
    refresh,
    active: () => listeners.size > 0,
    subscribe: (notify: () => void) => {
      listeners.add(notify)
      return () => {
        listeners.delete(notify)
      }
    },
  }
}
export type Resource<T> = ReturnType<typeof resource<T>>
