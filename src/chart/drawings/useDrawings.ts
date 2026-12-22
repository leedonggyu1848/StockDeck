import { drawingColors } from '../../ui/tokens/chart.ts'
import { timeline } from '../timeline.ts'
import { useMemo, useState, type KeyboardEvent } from 'react'
import type { Bar } from '../../market/series.ts'
import { marketBars } from '../../market/history.ts'
import type { ChartState, DrawingPrefs } from '../model.ts'
import { barIndex, indexForTime } from '../geometry.ts'
import { anchorPoint, nextAnchorColor } from './avwap.ts'
import { translate } from './math.ts'
import {
  hasText,
  newDrawing,
  withAnchors,
  type Drawing,
  type DrawingKind,
  type Point,
  type Tool,
} from './model.ts'

type Lines = readonly Drawing[]
type History = { past: Lines[]; future: Lines[]; current?: Lines }
const empty: Lines = []
let clipboard: Lines = empty

export function useDrawings(
  state: ChartState,
  bars: readonly Bar[],
  update: (s: ChartState) => void,
) {
  const { drawings, stock, interval, drawingPrefs: prefs } = state
  const [tool, setTool] = useState<Tool>('cursor')
  const [chosenColor, setChosenColor] = useState<string | null>(null)
  const [ids, setIds] = useState<string[]>([])
  const [undoState, setUndoState] = useState<History>({ past: [], future: [] })
  const [editor, setEditor] = useState<Drawing | null>(null)
  const [layers, setLayers] = useState(false)
  // 동기화한 다른 창에서 도형을 바꾼 경우 이전 스냅샷을 덮어쓰지 않는다.
  const history = undoState.current === drawings ? undoState : { past: [], future: [] }
  const current = useMemo(
    () =>
      drawings.filter((d) => d.code === stock.code && (d.interval === interval || d.allIntervals)),
    [drawings, stock, interval],
  )
  const lines = useMemo(
    () => (prefs.hidden ? empty : current.filter((d) => !d.hidden)),
    [current, prefs.hidden],
  )
  const selected = useMemo(() => lines.filter((d) => ids.includes(d.id)), [lines, ids])
  function changePrefs(v: Partial<DrawingPrefs>) {
    update({ ...state, drawingPrefs: { ...prefs, ...v } })
  }
  function choose(next: Tool) {
    setTool(next)
    setIds([])
    if (prefs.hidden && next !== 'cursor') changePrefs({ hidden: false })
  }
  function cancel() {
    choose('cursor')
    setEditor(null)
  }
  function replace(next: Lines, selection: string[] = [], show = false) {
    setUndoState({ past: [...history.past.slice(-59), drawings], current: next, future: [] })
    update({ ...state, drawings: next, drawingPrefs: show ? { ...prefs, hidden: false } : prefs })
    setIds(selection)
  }
  function travel(redo: boolean) {
    const { past, future } = history
    const next = redo ? future.at(-1) : past.at(-1)
    if (!next) return
    setUndoState({
      past: redo ? [...past, drawings] : past.slice(0, -1),
      current: next,
      future: redo ? future.slice(0, -1) : [...future, drawings],
    })
    update({ ...state, drawings: next })
    setIds([])
  }
  function save(next: Drawing) {
    replace(
      drawings.some((d) => d.id === next.id)
        ? drawings.map((d) => (d.id === next.id ? next : d))
        : [...drawings, next],
      [next.id],
      true,
    )
    setEditor(null)
  }
  function colorFor(kind: Tool) {
    return (
      chosenColor ?? (kind === 'avwap' ? nextAnchorColor(current) : null) ?? drawingColors.default
    )
  }
  function create(kind: DrawingKind, point: Point) {
    return newDrawing(kind, stock.code, interval, colorFor(kind), point)
  }
  function finish(line: Drawing) {
    if (hasText(line.kind)) setEditor(line)
    else save(line)
  }
  function addVwap(index: number) {
    const bar = bars[index]
    if (bar) save(create('avwap', anchorPoint(bar)))
  }
  function selectOne(d: Drawing, multi = false) {
    if (!multi) setIds([d.id])
    else setIds(ids.includes(d.id) ? ids.filter((v) => v !== d.id) : [...ids, d.id])
  }
  function move(next: Lines) {
    const lookup = new Map(next.map((d) => [d.id, d]))
    replace(
      drawings.map((d) => lookup.get(d.id) ?? d),
      next.map((d) => d.id),
    )
  }
  function patch(items: Lines, v: Partial<Drawing>) {
    replace(
      drawings.map((d) => (items.includes(d) ? { ...d, ...v } : d)),
      ids,
    )
  }
  function reorder(d: Drawing, by: number) {
    const all = [...drawings]
    const other = current[current.indexOf(d) + by]
    if (!other) return
    all[drawings.indexOf(d)] = other
    all[drawings.indexOf(other)] = d
    replace(all, ids)
  }
  function remove(items: Lines = selected) {
    if (items.some((d) => !d.locked))
      replace(drawings.filter((d) => !items.includes(d) || d.locked))
  }
  function offsetCopy(d: Drawing) {
    if (d.kind === 'avwap') {
      const i = indexForTime(bars, d.start.time, interval) ?? barIndex(bars, d.start.time)
      const bar = bars[i + 3] ?? bars[Math.max(0, i - 3)]
      return bar ? withAnchors(d, [anchorPoint(bar)]) : d
    }
    return translate(timeline(bars, interval), d, 3, Math.max(1, Math.round(d.start.price * 0.01)))
  }
  function duplicate(source: Lines = selected) {
    if (!source.length) return
    const copy = source.map((d) => ({
      ...offsetCopy(d),
      origin: undefined,
      id: crypto.randomUUID(),
      code: stock.code,
      interval,
      locked: false,
      hidden: false,
    }))
    replace(
      [...drawings, ...copy],
      copy.map((d) => d.id),
      true,
    )
  }
  function onKeyDown(e: KeyboardEvent) {
    if (
      e.defaultPrevented ||
      e.nativeEvent.isComposing ||
      !(e.target instanceof Element) ||
      e.target.closest('input,textarea,select,dialog,.popup,[contenteditable]')
    )
      return
    const key = e.key.toLowerCase()
    if (e.ctrlKey || e.metaKey) {
      switch (key) {
        case 'z':
          travel(e.shiftKey)
          break
        case 'y':
          travel(true)
          break
        case 'c':
          if (!selected.length) return
          clipboard = selected
          break
        case 'v':
          if (!clipboard.length) return
          duplicate(clipboard)
          break
        case 'd':
          if (!selected.length) return
          duplicate()
          break
        case 'a':
          setIds(lines.map((d) => d.id))
          break
        default:
          return
      }
    } else if (key === 'delete' || key === 'backspace') remove()
    else if (key === 'escape') cancel()
    else return
    e.preventDefault()
  }
  return {
    tool,
    choose,
    cancel,
    color: colorFor(tool),
    prefs,
    changePrefs,
    lines,
    current,
    selected,
    select: setIds,
    selectOne,
    history,
    travel,
    editor,
    editorBars:
      editor?.kind === 'avwap' && editor.interval !== interval
        ? marketBars(stock, editor.interval, state.display, state.minutePeriod)
        : bars,
    edit: setEditor,
    layers,
    showLayers: setLayers,
    save,
    addVwap,
    create,
    finish,
    move,
    patch,
    reorder,
    remove,
    duplicate,
    onKeyDown,
    paint: (color: string) => {
      setChosenColor(color)
      if (selected.length)
        patch(
          selected.filter((d) => !d.locked),
          { color },
        )
    },
  }
}
export type DrawingController = ReturnType<typeof useDrawings>
