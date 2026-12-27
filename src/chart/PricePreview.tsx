import { useLayoutEffect, useRef } from 'react'
import { useSize } from '@/ui'
import { sourceLabel } from '../market/data.ts'
import { day, won } from '../market/format.ts'
import { barEnd, type Bar } from '../market/series.ts'
import type { Theme } from '../workspace/state.ts'
import { geometry, viewport } from './geometry.ts'
import type { ChartState } from './model.ts'
import { autoPrice } from './options.ts'
import { palette } from './canvas.ts'
import { paintChart } from './paint.ts'

// 전체 이력에 의존하는 지표와 하이킨 아시는 이 단계에서 계산하지 않는다.
export function PricePreview({
  bars,
  state,
  theme,
}: {
  bars: readonly Bar[]
  state: ChartState
  theme: Theme
}) {
  const plot = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const size = useSize(plot)
  const { interval, display } = state
  const { count, offset } = viewport(state, bars.length)
  const last = bars[bars.length - 1 - offset]!
  const first = bars[bars.length - count - offset]!
  useLayoutEffect(() => {
    if (!canvas.current || !size.width || !size.height) return
    const g = geometry(
      size,
      bars,
      [],
      { count, offset },
      { interval, display: { ...display, ...autoPrice, type: '캔들' } },
    )
    paintChart(canvas.current, g, interval, palette(display))
  }, [size, display, bars, count, offset, interval, theme])
  return (
    <div ref={plot} className="price-plot price-preview" aria-busy="true">
      <canvas ref={canvas} aria-label={state.stock.name + ' 기초 시세 미리보기'} role="img" />
      <div className="chart-legend" role="status">
        <div>
          {sourceLabel(interval, display, state.stock)} · {interval}봉 미리보기 · {won(last.close)}
        </div>
        <div>
          {day(first.time)} – {day(barEnd(last))}
        </div>
        <span>전체 이력을 불러온 뒤 지표와 분석을 표시해요.</span>
      </div>
    </div>
  )
}
