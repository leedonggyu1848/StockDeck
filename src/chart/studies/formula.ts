import { aggregate, bucket, type Interval, type Bar } from '../../market/series.ts'
import { ema, rsi, type Series } from './averages.ts'
import { extrema, lag, pair, smooth } from './technical.ts'

const operators: Record<string, (a: number, b: number) => number> = {
  '+': (a, b) => a + b,
  '-': (a, b) => a - b,
  '*': (a, b) => a * b,
  '/': (a, b) => a / b,
  '>': (a, b) => Number(a > b),
  '<': (a, b) => Number(a < b),
  '=': (a, b) => Number(a === b),
  '>=': (a, b) => Number(a >= b),
  '<=': (a, b) => Number(a <= b),
  '!=': (a, b) => Number(a !== b),
  AND: (a, b) => Number(!!a && !!b),
  OR: (a, b) => Number(!!a || !!b),
}
const rank: Record<string, number> = {
  OR: 1,
  AND: 2,
  '>': 3,
  '<': 3,
  '=': 3,
  '>=': 3,
  '<=': 3,
  '!=': 3,
  '+': 4,
  '-': 4,
  '*': 5,
  '/': 5,
}
type Field = 'open' | 'high' | 'low' | 'close' | 'volume'
type Expr =
  | { kind: 'extra'; name: string }
  | { kind: 'frame'; interval: Interval; input: Expr }
  | { kind: 'number'; value: number }
  | { kind: 'field'; field: Field }
  | { kind: 'op'; symbol: string; left: Expr; right: Expr }
  | { kind: 'function'; name: string; input: Expr; period: number }
const fields = new Map<string, Field>([
  ['O', 'open'],
  ['H', 'high'],
  ['L', 'low'],
  ['C', 'close'],
  ['V', 'volume'],
  ['OPEN', 'open'],
  ['HIGH', 'high'],
  ['LOW', 'low'],
  ['CLOSE', 'close'],
  ['VOLUME', 'volume'],
])
const functions = ['SMA', 'MA', 'EMA', 'WMA', 'LAG', 'MAX', 'MIN', 'RSI', 'ABS']

// 숫자와 OHLCV 시계열만 해석한다. 함수 호출, 연산자, 참조 범위는 여기서 제한한다.
export function parseFormula(text: string, extra?: ReadonlySet<string>): Expr {
  if (!text.trim() || text.length > 300) throw Error('수식을 1~300자로 입력하세요.')
  const tokens = text.toUpperCase().match(/\d+(?:\.\d+)?|[A-Z_][A-Z_0-9]*|>=|<=|!=|[^\s]/g) ?? []
  if (tokens.length > 100) throw Error('수식이 너무 복잡해요.')
  let pos = 0
  function expect(symbol: string) {
    if (tokens[pos++] !== symbol) throw Error(symbol + ' 기호가 필요해요.')
  }
  function primary(): Expr {
    const token = tokens[pos++]
    if (!token) throw Error('값이 필요해요.')
    if (token === '(') {
      const expr = expression(0)
      expect(')')
      return expr
    }
    if (token === '-')
      return { kind: 'op', symbol: '-', left: { kind: 'number', value: 0 }, right: primary() }
    if (Number.isFinite(Number(token))) return { kind: 'number', value: Number(token) }
    const field = fields.get(token)
    if (field) return { kind: 'field', field }
    if (extra?.has(token)) return { kind: 'extra', name: token }
    if (extra && ['DAY', 'WEEK', 'MONTH'].includes(token)) {
      expect('(')
      const input = expression(0)
      expect(')')
      return {
        kind: 'frame',
        interval: token === 'DAY' ? '일' : token === 'WEEK' ? '주' : '월',
        input,
      }
    }
    if (!functions.includes(token)) throw Error('사용할 수 없는 항목 · ' + token)
    expect('(')
    let input = expression(0),
      period = 1
    if (token === 'RSI' && input.kind === 'number') {
      period = input.value
      input = { kind: 'field', field: 'close' }
    } else if (token !== 'ABS') {
      expect(',')
      period = Number(tokens[pos++])
    }
    if (!Number.isInteger(period) || period < 1 || period > 250)
      throw Error('기간은 1~250 사이 정수로 입력하세요.')
    if (token === 'RSI' && input.kind !== 'field') throw Error('RSI는 기본 시세 필드만 지원해요.')
    expect(')')
    return { kind: 'function', name: token, input, period }
  }
  function expression(priority: number): Expr {
    let left = primary()
    while (pos < tokens.length) {
      const symbol = tokens[pos] ?? ''
      const level = rank[symbol] ?? 0
      if (level <= priority) break
      pos++
      left = { kind: 'op', symbol, left, right: expression(level) }
    }
    return left
  }
  const tree = expression(0)
  if (pos !== tokens.length) throw Error('수식을 확인하세요 · ' + tokens[pos])
  return tree
}
// 현재 봉을 계산하는 데 필요한 이전 봉 수다. 재귀식과 외부·상위 주기 자료는 잘라내지 않는다.
export function formulaLookback(expr: Expr): number {
  switch (expr.kind) {
    case 'field':
    case 'number':
      return 0
    case 'frame':
    case 'extra':
      return Infinity
    case 'op':
      return Math.max(formulaLookback(expr.left), formulaLookback(expr.right))
    case 'function':
      if (expr.name === 'EMA' || expr.name === 'RSI') return Infinity
      return formulaLookback(expr.input) + expr.period - (expr.name === 'LAG' ? 0 : 1)
  }
}

export function formulaError(text: string) {
  try {
    parseFormula(text)
    return ''
  } catch (e) {
    return e instanceof Error ? e.message : '올바른 수식이 필요해요.'
  }
}
export function formula(
  text: string,
  bars: readonly Bar[],
  extra?: ReadonlyMap<string, Series>,
): Series {
  function evaluate(node: Expr, source: readonly Bar[] = bars): Series {
    const run = (expr: Expr) => evaluate(expr, source)
    switch (node.kind) {
      case 'extra': {
        if (source !== bars) throw Error('상위 주기에는 OHLCV 수식만 사용할 수 있습니다.')
        return extra!.get(node.name)!
      }
      case 'frame': {
        if (source !== bars) throw Error('주기 함수는 중첩할 수 없습니다.')
        const higher = aggregate(bars, node.interval)
        const values = evaluate(node.input, higher)
        let completed = -1
        return bars.map((b) => {
          while (
            higher[completed + 1] &&
            bucket(higher[completed + 1]!.time, node.interval) < bucket(b.time, node.interval)
          )
            completed++
          return values[completed] ?? null
        })
      }
      case 'number':
        return source.map(() => node.value)
      case 'field':
        return source.map((b) => b[node.field])
      case 'op': {
        const fn = operators[node.symbol]
        if (!fn) throw Error('연산자를 확인하세요.')
        return pair(run(node.left), run(node.right), fn)
      }
      case 'function': {
        const input = run(node.input),
          n = node.period
        switch (node.name) {
          case 'RSI':
            return rsi(
              input.map((v) => v ?? 0),
              n,
            )
          case 'EMA':
            return ema(input, n)
          case 'WMA':
            return smooth(input, n, 'weighted')
          case 'MIN':
            return extrema(input, n, 'min')
          case 'MAX':
            return extrema(input, n, 'max')
          case 'ABS':
            return input.map((x) => (x === null ? null : Math.abs(x)))
          case 'LAG':
            return lag(input, n)
          default:
            return smooth(input, n)
        }
      }
    }
  }
  return evaluate(parseFormula(text, extra && new Set(extra.keys()))).map((x) =>
    x !== null && Number.isFinite(x) && Math.abs(x) < 1e18 ? x : null,
  )
}
