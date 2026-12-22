// 저장할 수 있는 지표와 도형은 생성 시점의 6자리 색상 값을 보관한다.
export const studyColors = {
  default: '#9771fa',
  bands: '#509bec',
  ma: '#ecaa38',
  ema: '#e075c2',
  vol: '#469bdb',
  macd: '#459ee4',
  supertrend: '#19b79e',
  vwap: '#eb9840',
  profile: '#5089da',
} as const

export const strokeColors = {
  ma: ['#9a78f8', '#13ada0'],
  volume: ['#f55d76', '#5290fb'],
  supertrendDown: '#ef5267',
  extra: ['#e7a332', '#12b795', '#ee6170', '#51a9eb'],
} as const

export const ruleColors = { rsi: '#9776ff', vol: '#e6a23c', ma: '#22bea8' } as const

export const comparisonColors = [
  '#28b6b1',
  '#e79d32',
  '#e872c7',
  '#7497fb',
  '#b4a4fc',
  '#8bb867',
] as const
export const anchorColors = ['#e264a9', '#359ad9', '#86aa39', '#ed7e46', '#8b79e8'] as const
export const drawingColors = {
  default: '#17b6aa',
  resistance: '#f55d76',
  support: '#12b795',
  ai: '#9879f7',
} as const

export const eventColors = {
  실적: '#9374ec',
  배당: '#19a58d',
  분할: '#e29a36',
  공시: '#648ed9',
  뉴스: '#599cbb',
  매수: '#e55571',
  매도: '#437de5',
  노트: '#d49846',
} as const
