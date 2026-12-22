import { resolvePriceBasis } from '../market/series.ts'
import type { ChartState } from './model.ts'
import { autoPrice, type Display } from './options.ts'

type SeriesChange = Partial<Pick<ChartState, 'stock' | 'interval' | 'minutePeriod' | 'count'>>

// 종목·주기·조회 범위가 바뀌면 최신 봉과 자동 가격축으로 돌아간다.
// 사용자가 지정한 여백, 도형, 지표와 시세 기준은 이어서 사용한다.
export function changeSeries(state: ChartState, change: SeriesChange): ChartState {
  return {
    ...state,
    ...change,
    offset: 0,
    display: { ...state.display, ...autoPrice },
  }
}

export function displayChange(state: ChartState, display: Display) {
  const current = resolvePriceBasis(state.interval, state.display)
  if (current === resolvePriceBasis(state.interval, display)) return { display }
  return { offset: 0, display: { ...display, ...autoPrice } }
}
