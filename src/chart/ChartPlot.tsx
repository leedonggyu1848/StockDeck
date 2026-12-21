import {
  useImperativeHandle,
  type RefObject,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
} from 'react'
import { usePlotPointer } from './drawings/usePlotPointer.ts'
import type { DrawingController } from './drawings/useDrawings.ts'
import type { Bar } from '../market/series.ts'
import { useSize } from '../ui/useSize.ts'
import { exportChart } from './export.ts'
import { type ViewChange } from './navigation.ts'
import type { ChartTarget } from './ChartControls.tsx'
import { Legend, type StudyActions } from './Legend.tsx'
import { geometry, viewport, zoom } from './geometry.ts'
import { paintOverlay } from './drawing.ts'
import { calculate } from './indicators.ts'
import { palette } from './canvas.ts'
import { paintChart } from './paint.ts'
import type { ChartState } from './model.ts'
import type { Theme } from '../workspace/state.ts'

type Props = {
  actions: StudyActions
  focus: string
  state: ChartState
  bars: readonly Bar[]
  theme: Theme
  d: DrawingController
  analyze: (first: number, last: number) => void
  image: RefObject<(() => void) | null>
  menu: (v: ChartTarget) => void
  changeView: (v: ViewChange) => void
}
export function ChartPlot({
  image,
  menu,
  actions,
  focus,
  state,
  bars,
  theme,
  d,
  analyze,
  changeView,
}: Props) {
  const { lines, selected } = d
  const container = useRef<HTMLDivElement>(null)
  const main = useRef<HTMLCanvasElement>(null)
  const overlay = useRef<HTMLCanvasElement>(null)
  const size = useSize(container)
  const { offset, count, interval, studies } = state
  const calculated = useMemo(
    () => calculate(bars, studies, state.stock, interval),
    [bars, studies, state.stock, interval],
  )
  const g = useMemo(
    () => geometry(size, bars, calculated, { offset, count }, { display: state.display, focus }),
    [size, bars, calculated, offset, count, state.display, focus],
  )

  const pointer = usePlotPointer({ g, d, menu, changeView, analyze })
  const { cursor, preview, range } = pointer
  useImperativeHandle(image, () => () => exportChart(g, state, lines), [g, state, lines])
  useLayoutEffect(() => {
    if (main.current && size.width > 0)
      paintChart(main.current, g, interval, palette(state.display))
  }, [g, interval, theme, size])
  useLayoutEffect(() => {
    if (overlay.current && size.width > 0)
      paintOverlay(overlay.current, g, palette(state.display), {
        cursor,
        lines,
        selected,
        preview,
        range,
        interval,
      })
  }, [g, interval, theme, size, cursor, lines, selected, preview, range])

  useEffect(() => {
    const target = container.current
    function wheel(e: WheelEvent) {
      if (
        !target ||
        e.ctrlKey ||
        e.metaKey ||
        pointer.busy() ||
        !(e.target instanceof HTMLCanvasElement)
      )
        return
      e.preventDefault()
      const anchor = Math.min(
        1,
        Math.max(0, (e.clientX - target.getBoundingClientRect().left) / g.innerWidth),
      )
      if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
        changeView(zoom(g, bars.length, e.deltaY > 0 ? 1.16 : 0.86, anchor))
      } else {
        changeView(
          viewport(
            { count: g.count, offset: g.offset - Math.round(e.deltaX / g.step) },
            bars.length,
          ),
        )
      }
    }
    target?.addEventListener('wheel', wheel, { passive: false })
    return () => target?.removeEventListener('wheel', wheel)
  }, [g, bars, changeView])

  const index = cursor ? g.indexAt(cursor.x) : g.start + g.count - 1
  return (
    <div
      className="price-plot"
      data-density={g.priceTop < 40 ? 'short' : g.priceTop < 60 ? 'medium' : 'full'}
      ref={container}
      style={{ minHeight: 138 + g.bands.length * 43 }}
    >
      <canvas aria-hidden="true" ref={main} />
      <canvas
        ref={overlay}
        tabIndex={0}
        aria-label={state.stock.name + ' ' + interval + '봉 차트'}
        style={{ cursor: pointer.pointer }}
        {...pointer.handlers}
        onKeyDown={(e) => {
          pointer.key(e.key)
          if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
            e.preventDefault()
            changeView(
              viewport(
                { count: g.count, offset: g.offset + (e.key === 'ArrowLeft' ? 5 : -5) },
                bars.length,
              ),
            )
          }
        }}
      />
      <Legend
        actions={actions}
        g={g}
        stock={state.stock}
        bars={bars}
        index={index}
        interval={interval}
      />
    </div>
  )
}
