import { useEffect, useRef, useState } from 'react'
import { providerName } from './reply.ts'

type Connection =
  | { state: 'checking' | 'missing' | 'failed'; provider?: undefined }
  | { state: 'ready' | 'changed'; provider: string }

async function read(signal: AbortSignal, expected?: string): Promise<Connection> {
  try {
    const provider = await providerName(signal)
    if (!provider) return { state: 'missing' }
    return { state: expected && provider !== expected ? 'changed' : 'ready', provider }
  } catch {
    return { state: 'failed' }
  }
}

export function useProvider() {
  const [connection, setConnection] = useState<Connection>({ state: 'checking' })
  const active = useRef<AbortController | null>(null)
  useEffect(() => {
    const controller = new AbortController()
    active.current = controller
    void read(controller.signal).then((result) => {
      if (!controller.signal.aborted) setConnection(result)
    })
    return () => active.current?.abort()
  }, [])
  async function check(expected?: string) {
    active.current?.abort()
    const controller = new AbortController()
    active.current = controller
    setConnection({ state: 'checking' })
    const next = await read(controller.signal, expected)
    if (controller.signal.aborted) return false
    setConnection(next)
    return next.state === 'ready'
  }
  return { ...connection, check }
}
