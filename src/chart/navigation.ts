import { clamp, viewport, zoom, type Geometry, type Location, type Viewport } from './geometry.ts'
import { autoPrice, type Display } from './options.ts'

export type ViewChange = Partial<Viewport> & { display?: Partial<Display> }
export type DragView = { kind: 'pan' | 'price' | 'time'; origin: Location; geometry: Geometry }
export const resetView: ViewChange = {
  count: 120,
  offset: 0,
  display: autoPrice,
}
export function dragView(
  { kind, origin, geometry: g }: DragView,
  pos: Location,
  total: number,
): ViewChange {
  const dx = pos.x - origin.x,
    dy = pos.y - origin.y
  const { yZoom, yShift } = g.display
  if (kind === 'time') return zoom(g, total, Math.exp(dx / 230), 1)
  if (kind === 'price') return { display: { yZoom: clamp(yZoom * Math.exp(-dy / 160), 0.2, 8) } }
  const offset = g.offset + Math.round(dx / g.step)
  return {
    ...viewport({ offset, count: g.count }, total),
    display: {
      yShift: origin.y < g.priceBottom ? clamp(yShift + dy / g.plotPixels, -3, 3) : yShift,
    },
  }
}
