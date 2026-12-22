import { isStudyAvailable, type StudyContext } from './availability.ts'
import { defaultStudy, type Study } from './config.ts'
import { definition, type StudyId } from './registry.ts'

function template(name: string, ...keys: StudyId[]) {
  const data: readonly Study[] = keys.map((key) => defaultStudy(definition(key)))
  return { name, data }
}
export const studyTemplates = (context: StudyContext) => [
  template('기본 · 가격과 거래량', 'ma', 'vol', 'rsi'),
  template('거래량과 모멘텀', 'vwap', 'ema', 'vol', 'stoch'),
  template('추세 추종', 'ma', 'supertrend', 'macd', 'adx'),
  template('과매도 탐색', 'boll', 'rsi', 'stochRsi'),
  !isStudyAvailable(definition('foreigner'), context)
    ? template('거래대금과 거래량 균형', 'ma', 'vol', 'amount', 'obv')
    : template('국내 수급', 'ma', 'foreigner', 'institution', 'program'),
  template('실적과 밸류에이션', 'perBand', 'sales', 'profit', 'roe'),
]
