import { csv } from '../ui/csv.ts'
import { day } from './format.ts'
import { rateSource } from './export.ts'
import { numericUnit, rangeText } from './numericFilters.ts'
import { changeScope, type RangeChange } from './rangeChanges.ts'
import type { Market } from './rankings.ts'
import type { ListOptions } from './stockList.ts'

type Params = {
  rows: readonly RangeChange[]
  options: ListOptions
  market: Market
  previous: number
  time: number
  past: boolean
}

// 탭·미충족 항목·검색 범위를 좁힌 상태에서도 날짜별 전체 건수를 재현할 수 있게 합집합을 저장한다.
export function rangeChangeCsv({ rows, options, market, previous, time, past }: Params) {
  const { ranges } = options
  const scope = changeScope(options)
  const rules = ranges.map(rangeText).join(' · ')
  const dates = [previous, time].map((t) => day(t).replaceAll('.', '-'))
  const columns = [
    '종목코드',
    '변화',
    '이전일(KST)',
    '기준일(KST)',
    '시장 범위',
    '목록 조건',
    '수치 조건',
    '출처',
  ]
  for (const label of ['이전일', '기준일']) {
    columns.push(
      ...['종목명', '시장', '목록 일치', '비교 보류 사유', '등락률 구분'].map(
        (c) => label + ' ' + c,
      ),
    )
    for (const { field } of ranges)
      columns.push(
        label + ' ' + field + '(' + numericUnit(field) + ')',
        label + ' ' + field + ' 판정',
      )
  }
  return csv({
    columns,
    rows: rows.map((row) => {
      const line: (string | number | undefined)[] = [
        row.code,
        row.group,
        ...dates,
        market,
        scope,
        rules,
        '금융위원회 주식시세정보 · KRX 원주가',
      ]
      for (const key of ['before', 'after'] as const) {
        const { stock, metrics, matched, issue } = row[key]
        if (
          stock &&
          (stock.code !== row.code || stock.quote?.time !== (key === 'before' ? previous : time))
        )
          throw Error('시세가 일치하지 않습니다.')
        if (metrics.length !== ranges.length) throw Error('적용한 조건 수가 다릅니다.')
        line.push(
          stock?.name,
          stock?.market,
          matched ? '예' : '아니요',
          issue,
          stock ? rateSource(stock, key === 'before' || past) : undefined,
        )
        for (const [i, m] of metrics.entries()) {
          const range = ranges[i]!
          if (
            m.range.field !== range.field ||
            m.range.min !== range.min ||
            m.range.max !== range.max ||
            m.range.exclusive !== range.exclusive
          )
            throw Error('적용한 조건이 다릅니다.')
          line.push(m.value, m.result)
        }
      }
      return line
    }),
  })
}
