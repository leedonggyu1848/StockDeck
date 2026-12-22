import { useCallback, useEffect, useRef, useState, type MouseEvent, type PointerEvent } from 'react'
import type { ChartTarget } from '../ChartControls.tsx'
import { dragView, resetView, type DragView, type ViewChange } from '../navigation.ts'
import type { Geometry, Location } from '../geometry.ts'
import { autoPrice } from '../options.ts'
import { hit } from './shapes.ts'
import { moveDrawing, type Handle } from './math.ts'
import {
  anchorCount,
  isFreehand,
  positionEnd,
  withAnchors,
  type Drawing,
  type Point,
} from './model.ts'
import type { DrawingController } from './useDrawings.ts'

type Pending = { line: Drawing; points: Point[] }
type Gesture =
  | DragView
  | { kind: 'create'; origin: Location; line: Drawing; samples: Point[] }
  | { kind: 'move'; origin: Location; items: Drawing[]; handle: Handle }
  | { kind: 'range'; origin: Location }
type Props = {
  g: Geometry
  d: DrawingController
  menu: (v: ChartTarget) => void
  changeView: (v: ViewChange) => void
  analyze: (a: number, b: number) => void
}
function location(e: MouseEvent) {
  const r = e.currentTarget.getBoundingClientRect()
  return { x: e.clientX - r.left, y: e.clientY - r.top }
}
export function usePlotPointer({ g, d, menu, changeView, analyze }: Props) {
  const { tool, lines, prefs, selected } = d
  const gesture = useRef<Gesture | null>(null)
  const busy = useCallback(() => !!gesture.current, [])
  const [cursor, setCursor] = useState<Location | null>(null)
  const [preview, setPreview] = useState<Drawing[]>([])
  const [pending, setPending] = useState<Pending | null>(null)
  const [range, setRange] = useState<[number, number] | null>(null)
  const snap = prefs.magnet
  function reset() {
    gesture.current = null
    // 도구나 원본 도형이 바뀌면 진행 중인 포인터 입력과 미리보기를 함께 취소한다.
    // oxlint-disable-next-line react/set-state-in-effect
    setPending(null)
    setPreview([])
    setRange(null)
  }
  useEffect(reset, [lines, tool])
  function complete(data: Pending) {
    if (data.points.length < 3) return
    d.finish(withAnchors(data.line, data.points))
    reset()
  }
  function down(e: PointerEvent<HTMLCanvasElement>) {
    if (e.button !== 0 || !e.isPrimary) return
    e.currentTarget.focus({ preventScroll: true })
    const origin = location(e)
    const point = g.unproject(origin, snap)
    e.currentTarget.setPointerCapture(e.pointerId)
    if (origin.y > g.plotHeight || origin.x > g.plotWidth) {
      gesture.current = { kind: origin.y > g.plotHeight ? 'time' : 'price', origin, geometry: g }
      return
    }
    if (tool === 'range') {
      gesture.current = { kind: 'range', origin }
      setRange([origin.x, origin.x])
      return
    }
    const multiSelect = !pending && (e.shiftKey || e.metaKey || e.ctrlKey)
    if (tool !== 'cursor' && !multiSelect) {
      if (origin.y > g.priceBottom) return
      if (tool === 'avwap') {
        if (origin.x < g.innerWidth) d.addVwap(g.indexAt(origin.x))
        return
      }
      const n = anchorCount(tool)
      if (pending) {
        if (tool === 'polygon' && e.detail > 1) {
          complete(pending)
          return
        }
        const tail = pending.points.at(-1)
        if (
          tool === 'polygon' &&
          tail &&
          Math.hypot(g.project(tail).x - origin.x, g.project(tail).y - origin.y) < 3
        )
          return
        const points = [...pending.points, point]
        if (points.length === 2 && n === 2) {
          d.finish(positionEnd(pending.line, point))
          reset()
          return
        }
        if (points.length >= n) complete({ line: pending.line, points })
        else setPending({ ...pending, points })
        return
      }
      d.select([])
      const line = d.create(tool, point)
      if (n === 1) d.finish(line)
      else if (n > 2) {
        setPending({ line, points: [point] })
        setPreview([line])
      } else {
        gesture.current = { kind: 'create', line, origin, samples: [] }
        setPreview([line])
      }
      return
    }
    if (origin.y < g.priceBottom) {
      for (const item of lines.toReversed()) {
        const handle = hit(g, item, origin)
        if (handle === null) continue
        if (multiSelect) {
          d.selectOne(item, true)
          return
        }
        const multi = selected.includes(item) && selected.length > 1
        if (!multi) d.selectOne(item)
        if (!item.locked)
          gesture.current = {
            kind: 'move',
            origin,
            handle: multi ? 'body' : handle,
            items: multi ? selected.filter((s) => !s.locked) : [item],
          }
        return
      }
    }
    d.select([])
    gesture.current = { kind: 'pan', origin, geometry: g }
  }
  function move(e: PointerEvent<HTMLCanvasElement>) {
    if (!e.isPrimary) return
    const pos = location(e)
    setCursor(pos)
    if (!pending && !gesture.current) return
    const point = g.unproject(pos, snap)
    if (pending)
      setPreview([
        anchorCount(tool) === 2
          ? positionEnd(pending.line, point)
          : withAnchors(pending.line, [...pending.points, point]),
      ])
    const action = gesture.current
    if (!action) return
    switch (action.kind) {
      case 'move':
        setPreview(
          action.items.map((item) => moveDrawing(g, item, action.handle, action.origin, pos, snap)),
        )
        break
      case 'create': {
        if (isFreehand(tool)) {
          const prev = g.project(action.line.end)
          if (Math.hypot(prev.x - pos.x, prev.y - pos.y) < 2) return
          action.samples.push(action.line.end)
          action.line = {
            ...action.line,
            points: action.samples,
            end: point,
          }
        } else action.line = positionEnd(action.line, point)
        setPreview([action.line])
        break
      }
      case 'range':
        setRange([action.origin.x, pos.x])
        break
      case 'pan':
      case 'price':
      case 'time':
        changeView(dragView(action, pos, g.bars.length))
    }
  }
  function up(e: PointerEvent<HTMLCanvasElement>) {
    const action = gesture.current
    if (!action || !e.isPrimary) return
    gesture.current = null
    const pos = location(e)
    const moved = Math.hypot(action.origin.x - pos.x, action.origin.y - pos.y) > 3
    setPreview([])
    if (action.kind === 'create') {
      if (moved || isFreehand(tool)) d.finish(positionEnd(action.line, g.unproject(pos, snap)))
      else setPending({ line: action.line, points: [action.line.start] })
    }
    if (action.kind === 'range') {
      setRange(null)
      analyze(g.indexAt(action.origin.x), g.indexAt(pos.x))
    }
    if (action.kind === 'move' && moved)
      d.move(action.items.map((s) => moveDrawing(g, s, action.handle, action.origin, pos, snap)))
  }
  function doubleClick(e: MouseEvent) {
    if (pending && tool === 'polygon') {
      complete(pending)
      return
    }
    const pos = location(e)
    if (pos.y > g.plotHeight) changeView(resetView)
    else if (pos.x > g.plotWidth) changeView({ display: autoPrice })
    else if (tool === 'cursor') {
      const item = lines.toReversed().find((v) => !v.locked && hit(g, v, pos) !== null)
      if (item) d.edit(item)
    }
  }
  function context(e: MouseEvent) {
    e.preventDefault()
    if (pending) {
      reset()
      d.cancel()
      return
    }
    const pos = location(e)
    if (pos.y > g.priceBottom || pos.x > g.plotWidth) return
    menu({ x: e.clientX, y: e.clientY, point: g.unproject(pos, snap), index: g.timeIndexAt(pos.x) })
  }
  const movable =
    tool === 'cursor' &&
    cursor &&
    lines.some((item) => !item.locked && hit(g, item, cursor) !== null)
  const pointer =
    cursor && cursor.y > g.plotHeight
      ? 'ew-resize'
      : cursor && cursor.x > g.plotWidth
        ? 'ns-resize'
        : tool === 'avwap' && cursor && (cursor.x >= g.innerWidth || cursor.y > g.priceBottom)
          ? 'not-allowed'
          : movable
            ? 'move'
            : 'crosshair'
  return {
    cursor,
    preview,
    range,
    pointer,
    handlers: {
      onPointerDown: down,
      onPointerMove: move,
      onPointerUp: up,
      onDoubleClick: doubleClick,
      onContextMenu: context,
      onPointerCancel: reset,
      onPointerLeave: () => setCursor(null),
    },
    busy,
    key: (key: string) => {
      if (key === 'Escape') reset()
      if (key === 'Enter' && pending && tool === 'polygon') complete(pending)
    },
  }
}
