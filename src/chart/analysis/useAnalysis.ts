import { useEffect, useState } from 'react'
import { message, post } from '../../market/api.ts'

// 입력이 바뀌면 대기 중인 호출과 이전 결과를 모두 무효화한다.
export function useAnalysis<T>(endpoint: string, request: object | null) {
  const [response, setResponse] = useState<{ request: object; data?: T; error?: string }>()
  useEffect(() => {
    if (!request) return
    const controller = new AbortController()
    const timer = window.setTimeout(() => {
      const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(60_000)])
      post<T>(endpoint, request, signal).then(
        (data) => {
          if (!controller.signal.aborted) setResponse({ request, data })
        },
        (error) => {
          if (!controller.signal.aborted) setResponse({ request, error: message(error) })
        },
      )
    }, 160)
    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [endpoint, request])
  return response?.request === request ? response : undefined
}
