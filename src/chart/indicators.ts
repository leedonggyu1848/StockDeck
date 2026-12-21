import type { StockFlow } from '../market/api.ts'
import type { Benchmark } from './analysis/compare.ts'
import type { Bar, Interval } from '../market/series.ts'
import { samsung, type Listing } from '../market/catalog.ts'
import { definition, priceContext, type Definition } from './studies/registry.ts'
import type { Study } from './studies/config.ts'
import type { Series } from './studies/averages.ts'
export { sma, ema, bollinger, macd, rsi, type Series } from './studies/averages.ts'

export type StudyValues = Study & { def: Definition; lines: readonly Series[]; color: string }
export function calculate(
  bars: readonly Bar[],
  studies: readonly Study[],
  stock: Listing = samsung,
  interval: Interval = '일',
  reference?: Benchmark,
  trends?: readonly StockFlow[],
): StudyValues[] {
  const ctx = priceContext(stock, interval, bars, reference, trends)
  return studies
    .filter((s) => !s.hidden)
    .map((s) => {
      const base = definition(s.key)
      const shares =
        stock.quote &&
        ['foreigner', 'individual', 'institution', 'institutes', 'program', 'credit'].includes(
          s.key,
        )
      const krx = stock.quote && (s.key === 'amount' || s.key === 'cap')
      const def = shares ? { ...base, unit: '주' } : base
      const [a = 1, b = 1, c = 1] = s.periods
      const lines = def.compute(ctx, a, b, c, s.expression)
      return {
        ...s,
        name: krx ? 'KRX ' + s.name : s.name,
        def,
        lines,
        color: s.strokes[0]?.color ?? def.color,
      }
    })
}
