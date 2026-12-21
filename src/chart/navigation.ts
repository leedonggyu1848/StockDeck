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
  // 여백과 봉 수를 같은 정수 봉 단위로 바꿔 양 끝에서도 가로 배율을 유지한다.
  const room = Math.floor((maxPadding - padding) / fraction + 1e-9)
  const extra = Math.floor((padding - standard.padding) / fraction + 1e-9)
  const recover = g.offset === 0 ? clamp(movement, 0, Math.max(0, extra)) : 0
  const hidden = clamp(-overflow, 0, room)
  const view = viewport({ offset: overflow - recover, count: g.count - hidden + recover }, total)
  const space = clamp(padding + (g.count - view.count) * fraction, 0, maxPadding)
  return {
    ...view,
    display: {
      padding: space,
      yShift: origin.y < g.priceBottom ? clamp(yShift + dy / g.plotPixels, -3, 3) : yShift,
    },
  }
}
