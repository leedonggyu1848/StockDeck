import { usePublishDate } from '../market/chartDate.ts'
import { useResource } from '../market/useData.ts'
import { isIntraday } from '../market/series.ts'
import { definition } from './studies/registry.ts'
import { resources, flowSource, hasToss } from '../market/data.ts'
import type { Color } from '../workspace/links.ts'
import { useLinkedCursor } from './useLinkedCursor.ts'
import { highlights } from './analysis/rules.ts'
import type { useComparisons } from './analysis/CompareDialog.tsx'
import { eventGroups, styles, type ChartEvent } from './events/events.ts'
import {
  useImperativeHandle,
  type RefObject,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
} from 'react'
import { usePlotPointer } from './drawings/usePlotPointer.ts'
import { anchoredLines } from './drawings/avwap.ts'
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
  futureBars: number
  crosshair?: Color
  comparison: ReturnType<typeof useComparisons>
  events: readonly ChartEvent[]
  showEvents: (items: ChartEvent[]) => void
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
  futureBars,
  crosshair,
  comparison,
  events,
  showEvents,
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
  const { basePrice, lines: comparisons, reference } = comparison
  const financials = resources(state.stock.code).financials.read().data
  const kinds = hasToss
    ? [
        ...new Set(
          studies
            .filter((s) => !s.hidden && s.key !== 'amount' && definition(s.key).category === '수급')
            .map(({ key }) =>
              key.startsWith('short')
                ? 'short'
                : key.startsWith('credit')
                  ? 'credit'
                  : key === 'program'
                    ? 'program'
                    : key === 'loan'
                      ? 'lending'
                      : 'investor',
            ),
        ),
      ]
        .sort()
        .join(',')
    : ''
  const requiresFlows = !!kinds
  const trends = useResource(
    flowSource(
      state.stock.code,
      isIntraday(interval) ? state.minutePeriod?.oldest : undefined,
      kinds,
    ),
    requiresFlows,
  )
  const trendError = trends.error || trends.data?.warnings.join(' · ')
  const calculated = useMemo(
    () => calculate(bars, studies, state.stock, interval, reference, trends.data?.records),
    [bars, studies, state.stock, interval, reference, financials, trends.data],
  )
  const signals = useMemo(() => highlights(bars, state.rules), [bars, state.rules])
  const avwaps = useMemo(() => anchoredLines(bars, interval, lines), [bars, interval, lines])
  const g = useMemo(
    () =>
      geometry(
        size,
        bars,
        calculated,
        { offset, count, futureBars },
        {
          display: state.display,
          focus,
          events,
          comparisons,
          basePrice,
          signals,
          interval,
          avwaps,
        },
      ),
    [
      interval,
      size,
      bars,
      calculated,
      offset,
      count,
      futureBars,
      state.display,
      focus,
      events,
      comparisons,
      basePrice,
      signals,
      avwaps,
    ],
  )

  const pointer = usePlotPointer({ g, d, menu, changeView, analyze })
  const { preview, range } = pointer
  const cursor = useLinkedCursor(g, pointer.cursor, crosshair, state.stock.code, interval)
  const pointed = pointer.cursor ? bars[g.indexAt(pointer.cursor.x)] : undefined
  usePublishDate(state.stock.code, pointed?.endTime ?? pointed?.time)
  useEffect(() => {
    if (d.tool !== 'cursor') overlay.current?.focus({ preventScroll: true })
  }, [d.tool])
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
      const frame = target.parentElement
      if (
        frame &&
        frame.scrollHeight > frame.clientHeight + 1 &&
        !e.shiftKey &&
        Math.abs(e.deltaY) > Math.abs(e.deltaX)
      )
        return
      e.preventDefault()
      const anchor = Math.min(
        1,
        Math.max(0, (e.clientX - target.getBoundingClientRect().left) / g.innerWidth),
      )
      if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
        if (e.deltaY > 0 && g.count === bars.length) return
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
      data-cursor-time={cursor ? bars[g.indexAt(cursor.x)]?.time : undefined}
      data-density={g.priceTop < 40 ? 'short' : g.priceTop < 60 ? 'medium' : 'full'}
      ref={container}
      style={{
        minHeight: g.bands.length <= 2 ? 138 + g.bands.length * 43 : 160 + g.bands.length * 58,
      }}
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
      {requiresFlows && (trendError || trends.loading || !trends.data?.records.length) && (
        <div className="study-load" role="status">
          {trends.loading ? (
            '토스증권 수급 조회 중…'
          ) : (
            <>
              {trendError || '조회 기간에 수급 자료가 없어요.'}{' '}
              <button onClick={trends.retry}>다시 시도</button>
            </>
          )}
        </div>
      )}
      {eventGroups(g, g.events).map(({ x, items, kind }) => {
        const many = items.length > 1
        const title =
          items
            .slice(0, 3)
            .map((e) => e.kind + ' · ' + e.title)
            .join(', ') + (items.length > 3 ? ' 외 ' + (items.length - 3) + '건' : '')
        return (
          <button
            key={x}
            className="event-mark"
            title={title}
            aria-label={title}
            style={{
              top: g.priceBottom - 27,
              left: x - 9,
              color: styles[kind].color,
              background: state.display.background || 'var(--panel)',
              pointerEvents: d.tool === 'cursor' ? 'auto' : 'none',
            }}
            onClick={() => showEvents(items)}
          >
            {many ? items.length : styles[kind].symbol}
          </button>
        )
      })}
      <Legend
        actions={actions}
        editDrawing={d.edit}
        g={g}
        stock={state.stock}
        bars={bars}
        index={index}
        interval={interval}
      />
    </div>
  )
}
