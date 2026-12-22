import { useEffect, useState } from 'react'
import { tradingDay } from './series.ts'

const dates = new EventTarget()
export function usePublishDate(code: string, time: number | undefined) {
  useEffect(() => {
    if (time === undefined) return
    dates.dispatchEvent(new CustomEvent(code, { detail: tradingDay(time) }))
    return () => {
      dates.dispatchEvent(new CustomEvent(code, { detail: null }))
    }
  }, [code, time])
}
export function useChartDate(code: string) {
  const [time, setTime] = useState<number | null>(null)
  useEffect(() => {
    const update = (e: Event) => setTime((e as CustomEvent<number | null>).detail)
    dates.addEventListener(code, update)
    return () => dates.removeEventListener(code, update)
  }, [code])
  return time
}
