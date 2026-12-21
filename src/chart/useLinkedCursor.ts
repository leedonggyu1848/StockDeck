import { useEffect, useId, useSyncExternalStore } from 'react'
import type { Interval } from '../market/series.ts'
import type { Color } from '../workspace/links.ts'
import { clamp, indexForTime, type Geometry, type Location } from './geometry.ts'

type Sample = { time: number; price: number | null; code: string; relativeY: number }
// 커서를 보낸 창만 지울 수 있다. 연결된 다른 창의 배율 변경은 커서 이탈이 아니다.
const active = new Map<Color, { id: string; sample: Sample }>()
const bus = new EventTarget()
function subscribe(listener: () => void) {
  bus.addEventListener('cursor', listener)
  return () => bus.removeEventListener('cursor', listener)
}
function send(group: Color, id: string, sample: Sample | null) {
  if (sample) active.set(group, { id, sample })
  else if (active.get(group)?.id === id) active.delete(group)
  else return
  bus.dispatchEvent(new Event('cursor'))
}

export function useLinkedCursor(
  g: Geometry,
  local: Location | null,
  group: Color | undefined,
  code: string,
  interval: Interval,
) {
  const id = useId()
  const remote = useSyncExternalStore(subscribe, () => {
    const current = group && active.get(group)
    return current && current.id !== id ? current.sample : null
  })
  useEffect(() => {
    if (!group) return
    return () => send(group, id, null)
  }, [id, group])
  useEffect(() => {
    if (!group) return
    const bar = local && g.stamps[g.timeIndexAt(local.x)]
    const sample =
      local && bar && local.x <= g.plotWidth && local.y <= g.plotHeight
        ? {
            code,
            time: bar.time,
            price: local.y <= g.priceBottom ? g.priceAt(local.y) : null,
            relativeY: local.y / g.plotHeight,
          }
        : null
    send(group, id, sample)
  }, [g, local, group, id, code])
  if (local || !remote || !group) return local
  const i = indexForTime(g.stamps, remote.time, interval)
  if (i === null || i < g.start || g.x(i) > g.plotWidth) return null
  const y =
    remote.code === code && remote.price !== null
      ? g.y(remote.price)
      : remote.relativeY * g.plotHeight
  return { x: g.x(i), y: clamp(y, 0, g.plotHeight) }
}
