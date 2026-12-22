import { resolvePriceBasis, toPricingParams, type PriceBasis } from '../market/series.ts'
import type { ChartState } from './model.ts'
import { autoPrice, type Display } from './options.ts'

type SeriesChange = Partial<Pick<ChartState, 'stock' | 'interval' | 'minutePeriod' | 'count'>> & {
  basis?: PriceBasis
}

function resetSeriesView(display: Display) {
  return { offset: 0, display: { ...display, ...autoPrice } }
}

// 종목·주기·조회 범위가 바뀌면 최신 봉과 자동 가격축으로 돌아간다.
// 사용자가 지정한 여백, 도형, 지표를 유지하고 시세 기준은 명시한 경우에만 바꾼다.
export function changeSeries(state: ChartState, { basis, ...change }: SeriesChange): ChartState {
  const display = basis ? { ...state.display, ...toPricingParams(basis) } : state.display
  const next = { ...state, ...change, ...resetSeriesView(display) }
  delete next.target
  return next
}

export function displayChange(state: ChartState, display: Display) {
  const current = resolvePriceBasis(state.interval, state.display)
  if (current === resolvePriceBasis(state.interval, display)) return { display }
  return resetSeriesView(display)
}
