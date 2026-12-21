import { useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent } from 'react'
import type { Bar } from '../market/series.ts'
import { useSize } from '../ui/useSize.ts'
import { Legend, type StudyActions } from './Legend.tsx'
import { geometry, viewport, zoom, type Location, type Viewport } from './geometry.ts'
import { hit, moveDrawing, paintOverlay, type Handle } from './drawing.ts'
import { calculate } from './indicators.ts'
import { palette } from './canvas.ts'
import { paintChart } from './paint.ts'
import type { ChartState, Drawing, DrawingKind } from './model.ts'
import type { Theme } from '../workspace/state.ts'

type Gesture =
  | { kind: 'pan'; origin: Location; offset: number }
  | { kind: 'create'; origin: Location; line: Drawing }
  | { kind: 'move'; origin: Location; line: Drawing; handle: Handle }
type Props = {
  actions: StudyActions
  focus: string
  state: ChartState
  bars: readonly Bar[]
  theme: Theme
  tool: DrawingKind | 'cursor'
  color: string
  lines: readonly Drawing[]
  selected: Drawing | null
  select: (line: Drawing | null) => void
  draw: (line: Drawing, original?: Drawing) => void
  changeView: (v: Viewport) => void
  cancel: () => void
  remove: () => void
}
export function ChartPlot({
  actions,
  focus,
  state,
  bars,
  theme,
  tool,
  color,
  lines,
  selected,
  select,
  draw,
  changeView,
  cancel,
  remove,
}: Props) {
  const container = useRef<HTMLDivElement>(null)
  const main = useRef<HTMLCanvasElement>(null)
  const overlay = useRef<HTMLCanvasElement>(null)
  const gesture = useRef<Gesture | null>(null)
  const [cursor, setCursor] = useState<Location | null>(null)
  const [preview, setPreview] = useState<Drawing | null>(null)
  const [start, setStart] = useState<Drawing | null>(null)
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
        interval,
      })
  }, [g, interval, theme, size, cursor, lines, selected, preview])

  useEffect(() => {
    const target = container.current
    function wheel(e: WheelEvent) {
      if (!target || e.ctrlKey || e.metaKey || gesture.current) return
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

  function location(e: PointerEvent) {
    const rect = e.currentTarget.getBoundingClientRect()
    return { x: e.clientX - rect.left, y: e.clientY - rect.top }
  }
  function down(e: PointerEvent<HTMLCanvasElement>) {
    if (e.button !== 0 || !e.isPrimary) return
    const origin = location(e)
    const point = g.unproject(origin)
    e.currentTarget.focus({ preventScroll: true })
    if (origin.x > g.plotWidth) return
    e.currentTarget.setPointerCapture(e.pointerId)
    if (tool !== 'cursor') {
      if (origin.y > g.priceBottom) return
      if (start) {
        draw({ ...start, end: point })
        setStart(null)
        setPreview(null)
      } else {
        const line: Drawing = {
          code: state.stock.code,
          interval,
          kind: tool,
          color,
          start: point,
          end: point,
        }
        if (tool === 'horizontal') draw(line)
        else {
          gesture.current = { kind: 'create', line, origin }
          setPreview(line)
        }
      }
      return
    }
    if (origin.y <= g.priceBottom) {
      for (const line of [...lines].reverse()) {
        const handle = hit(g, line, origin)
        if (handle) {
          select(line)
          gesture.current = { kind: 'move', line, origin, handle }
          return
        }
      }
    }
    select(null)
    gesture.current = { kind: 'pan', origin, offset: g.offset }
  }

  function move(e: PointerEvent) {
    if (!e.isPrimary) return
    const pos = location(e)
    setCursor(pos)
    const action = gesture.current
    if (start) setPreview({ ...start, end: g.unproject(pos) })
    if (!action) return
    switch (action.kind) {
      case 'move':
        setPreview(moveDrawing(g, bars, action.line, action.handle, action.origin, pos))
        break
      case 'create':
        setPreview({ ...action.line, end: g.unproject(pos) })
        break
      case 'pan': {
        const next = viewport(
          {
            count: g.count,
            offset: action.offset + Math.round((pos.x - action.origin.x) / g.step),
          },
          bars.length,
        )
        if (next.offset !== g.offset) changeView(next)
        break
      }
    }
  }
  function up(e: PointerEvent) {
    const action = gesture.current
    if (!action || !e.isPrimary) return
    gesture.current = null
    const pos = location(e)
    const moved = Math.hypot(action.origin.x - pos.x, action.origin.y - pos.y) > 3
    setPreview(null)
    if (action.kind === 'create') {
      if (moved) draw({ ...action.line, end: g.unproject(pos) })
      else setStart(action.line)
    }
    if (action.kind === 'move' && moved)
      draw(moveDrawing(g, bars, action.line, action.handle, action.origin, pos), action.line)
  }
  function reset() {
    gesture.current = null
    setStart(null)
    setPreview(null)
  }
  useEffect(reset, [tool, lines])
  const index = cursor ? g.indexAt(cursor.x) : g.start + g.count - 1
  const movable = cursor && lines.some((d) => hit(g, d, cursor))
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
        style={{ cursor: tool === 'cursor' && movable ? 'move' : 'crosshair' }}
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={reset}
        onPointerLeave={() => setCursor(null)}
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            reset()
            cancel()
          }
          if (e.key === 'Delete' && selected) remove()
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
