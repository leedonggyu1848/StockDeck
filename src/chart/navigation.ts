import { clamp, viewport, zoom, type Geometry, type Location, type Viewport } from './geometry.ts'
import { autoPrice, maxPanPadding, standard, type Display } from './options.ts'

export type ViewChange = Partial<Viewport> & { display?: Partial<Display>; futureBars?: number }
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
  // 실제 봉과 오른쪽 빈 칸의 합을 유지해 끝에서 끌어도 배율이 바뀌지 않는다.
  const slots = Math.min(total, g.count + g.futureBars)
  const offset = g.offset - g.futureBars + Math.round(dx / g.step)
  const room = Math.floor(((maxPanPadding - padding) * g.plotWidth) / g.step + 1e-9)
  const view = viewport({ offset, count: slots - clamp(-offset, 0, room) }, total)
  return {
    ...view,
    futureBars: slots - view.count,
    display: {
      yShift: origin.y < g.priceBottom ? clamp(yShift + dy / g.plotPixels, -3, 3) : yShift,
    },
  }
}
