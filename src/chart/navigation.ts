import { clamp, viewport, zoom, type Geometry, type Location, type Viewport } from './geometry.ts'
import { autoPrice, maxPadding, standard, type Display } from './options.ts'

export type ViewChange = Partial<Viewport> & { display?: Partial<Display> }
export type DragView = { kind: 'pan' | 'price' | 'time'; origin: Location; geometry: Geometry }
export const resetView: ViewChange = {
  count: 120,
  offset: 0,
  display: { ...autoPrice, padding: standard.padding },
}
export function dragView(
  { kind, origin, geometry: g }: DragView,
  pos: Location,
  total: number,
): ViewChange {
  const dx = pos.x - origin.x,
    dy = pos.y - origin.y
  const { yZoom, yShift, padding } = g.display
  if (kind === 'time') return zoom(g, total, Math.exp(dx / 230), 1)
  if (kind === 'price') return { display: { yZoom: clamp(yZoom * Math.exp(-dy / 160), 0.2, 8) } }
  const movement = Math.round(dx / g.step)
  const fraction = g.step / g.plotWidth
  const overflow = g.offset + movement
  const margin = padding - standard.padding
  // 최신 봉을 넘겨 끌어 만든 공간은 반대 방향으로 끌면 먼저 줄어든다.
  const recover =
    g.offset === 0 && movement > 0 && margin > 0
      ? Math.min(movement, Math.round(margin / fraction))
      : 0
  const offset = overflow - recover
  const space = clamp(padding + (Math.max(0, -overflow) - recover) * fraction, 0, maxPadding)
  const count = Math.round(((1 - space) * g.plotWidth) / g.step)
  return {
    ...viewport({ offset, count }, total),
    display: {
      padding: space,
      yShift: origin.y < g.priceBottom ? clamp(yShift + dy / g.plotPixels, -3, 3) : yShift,
    },
  }
}
