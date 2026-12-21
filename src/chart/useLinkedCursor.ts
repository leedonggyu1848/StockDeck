import { useEffect, useId, useState } from 'react'
import type { Interval } from '../market/series.ts'
import type { Color } from '../workspace/links.ts'
import { clamp, indexForTime, type Geometry, type Location } from './geometry.ts'

type Sample = { time: number; price: number | null; code: string; relativeY: number }
type Packet = { group: Color; id: string; sample: Sample | null }
// 포인터 움직임은 세션 상태에 저장하거나 워크스페이스 전체를 다시 렌더링하지 않는다.
const bus = new EventTarget()
function send(packet: Packet) {
  bus.dispatchEvent(new CustomEvent('cursor', { detail: packet }))
}
export function useLinkedCursor(
  g: Geometry,
  local: Location | null,
  group: Color | undefined,
  code: string,
  interval: Interval,
) {
  const id = useId()
  const [remote, receive] = useState<Sample | null>(null)
  useEffect(() => {
    receive(null)
    if (!group) return
    function changed(e: Event) {
      if (!(e instanceof CustomEvent)) return
      const { detail }: CustomEvent<Packet> = e
      if (detail.group === group && detail.id !== id) receive(detail.sample)
    }
    bus.addEventListener('cursor', changed)
    return () => {
      bus.removeEventListener('cursor', changed)
      send({ group, id, sample: null })
    }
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
    send({ group, id, sample })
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
