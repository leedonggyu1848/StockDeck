import { clamp, viewport, zoom, type Geometry, type Location, type Viewport } from './geometry.ts'
import { autoPrice, standard, type Display } from './options.ts'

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
  const offset = g.offset + movement
  const space = clamp(padding + (Math.max(0, -offset) * g.step) / g.plotWidth, 0, 0.6)
  const count = Math.round(((1 - space) * g.plotWidth) / g.step)
  return {
    ...viewport({ offset, count }, total),
    display: {
      padding: space,
      yShift: origin.y < g.priceBottom ? clamp(yShift + dy / g.plotPixels, -3, 3) : yShift,
    },
  }
}
