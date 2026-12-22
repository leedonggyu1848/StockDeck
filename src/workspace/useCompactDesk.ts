import { useSyncExternalStore } from 'react'

const compactMedia = matchMedia('(max-width: 760px)')
const subscribe = (listener: () => void) => {
  compactMedia.addEventListener('change', listener)
  return () => compactMedia.removeEventListener('change', listener)
}
export function useCompactDesk() {
  return useSyncExternalStore(subscribe, () => compactMedia.matches)
}
