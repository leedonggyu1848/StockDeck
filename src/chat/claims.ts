import { plotTable } from './export.ts'
import { measurements, readAmount } from './measurements.ts'
import type { Answer, Table, ChartStep } from './protocol.ts'

type Reading = NonNullable<ReturnType<typeof readAmount>>
export type Claim = {
  where: string
  label: string
  metric: string
  params?: string
  reading: Reading
  context: string
  title?: string
  timing?: string
  refs?: number[]
  drawing?: boolean
}

export function referencesIn(text: string) {
  return [...text.matchAll(/\]\(\/source\/(\d+)\)/g)].map((m) => Number(m[1]))
}
function plain(text: string) {
  return text
    .replaceAll(/\[[^\]\n]*\]\(\/source\/\d+\)/g, '')
    .replaceAll(/\[([^\]\n]*)\]\([^)]+\)/g, '$1')
    .replaceAll(/[*_]/g, '')
}

function signed(reading: Reading, sell: boolean, metric: string) {
  const decline =
    reading.unit === '%' &&
    (metric.endsWith('증가율') || metric === '등락률') &&
    /^(?:[,·와과]\s*(?:영업이익|매출액?|순이익)(?:은|는|이|가)?\s*[\d,.]+%\s*)?(?:감소|하락|줄|빠졌|내렸)/.test(
      reading.tail,
    )
  if ((sell || decline) && reading.value > 0 && !reading.raw.startsWith('+'))
    return { ...reading, value: -reading.value, raw: '-' + reading.raw }
  return reading
}

function* sentence(line: string, period = ''): Generator<Claim> {
  const refs = referencesIn(line)
  const text = plain(line)
  for (const field of measurements(text)) {
    const suffix = text.slice(field.end, field.end + 95)
    const tail = suffix.replace(
      /^\s*(?:은|는|이|가|을|를)?\s*(?:[:=]|약|기준|현재|순매[수도]|[양음]수|전년(?:\s*동기)?(?:보다|\s*대비))?\s*/,
      '',
    )
    const reading = readAmount(tail)
    if (!reading) continue
    // Thresholds and hypothetical levels describe conditions, not observations.
    if (
      /^(?:이상|이하|미만|초과|[을를이가]?\s*(?:다시\s*)?(?:넘|돌파|깨지|이탈|하회|상회|밑으로|회복|기준선))/.test(
        reading.tail,
      )
    )
      continue
    const sell =
      field.label.includes('순매도') ||
      reading.tail.startsWith('순매도') ||
      suffix.slice(0, 8).includes('순매도')
    const metric = metricOf(field.metric, text, reading)
    yield {
      ...field,
      metric,
      label: metric === field.metric ? field.label : metric,
      reading: signed(reading, sell, metric),
      timing: text.slice(0, field.end) + ' ' + period,
      where: '본문',
      context: text.replace(reading.raw, ''),
      refs,
    }
  }
}

function metricOf(metric: string | undefined, heading: string, reading: Reading) {
  if (metric === '구간 수익률' && /전략|백테스트/.test(heading)) return '전략 수익률'
  if (
    metric &&
    ['매출', '영업이익', '순이익'].includes(metric) &&
    /전년|YoY/i.test(heading) &&
    reading.unit === '%'
  )
    return metric + ' 증가율'
  if (metric === '영업이익률' && reading.unit === '%p') return '영업이익률 변화'
  return metric ?? ''
}

function* cells(table: Table, where: string): Generator<Claim> {
  const columns = table.columns.map(plain)
  const headings = columns.map((c) => measurements(c).next().value)
  const fallback = measurements(table.title).next().value
  for (const [i, row] of table.rows.entries()) {
    const labels = row.map((cell, j) =>
      typeof cell === 'number' && /연도|회계년/.test(columns[j]!)
        ? String(cell)
        : typeof cell === 'string' && (!headings[j] || !readAmount(cell))
          ? plain(cell)
          : '',
    )
    const key =
      labels.find((s, j) => s && /항목|지표/.test(columns[j]!) && measurements(s).next().value) ||
      labels.find((s, j) => s && /항목|구분|지표|항목명/.test(columns[j]!)) ||
      labels[0] ||
      ''
    const fields = [...measurements(key)]
    const context = labels
      .filter((_s, j) => !/해석|설명|비고|출처|근거/.test(columns[j]!))
      .join(' ')
    const refs = referencesIn(row.join(' ') + ' ' + table.title)
    for (const [j, cell] of row.entries()) {
      if (cell == null) continue
      const column = columns[j]!
      if (
        /종목명|코드|티커|^종목$|^순위$|연도|기준일|공개일|^일자$|^기간$|^항목$|^구분$|^지표$/.test(
          column,
        )
      )
        continue
      const raw = plain(String(cell))
      if (!headings[j] && /^(?:19|20)\d\d$/.test(raw) && j === 0) continue
      const metrics = headings[j] ? [...measurements(column)] : fields
      const parts = metrics.length > 1 ? raw.split(/\s*[/·]\s*/) : [raw]
      // Do not assign half of a combined MACD / signal cell to the other series.
      if (metrics.length > 1 && parts.length !== metrics.length) continue
      for (const [part, value] of parts.entries()) {
        const name = metrics[part] ?? fallback
        const reading = readAmount(value, column + ' ' + key)
        if (!reading || reading.tail.length > 0 || (!name && !reading.unit)) continue
        const metric = metricOf(name?.metric, column + ' ' + key + ' ' + table.title, reading)
        const sell = (name?.label ?? '').includes('순매도')
        yield {
          where:
            (where + ' ' + table.title).slice(0, 58) +
            ' · ' +
            (i + 1) +
            '행 ' +
            column.slice(0, 24),
          metric,
          label: metric.endsWith('증가율') ? metric : (name?.label ?? column),
          params: name?.params,
          reading: signed(reading, sell, metric),
          context: context + ' ' + column,
          title: table.title,
          refs,
        }
      }
    }
  }
}

function* prose(markdown: string): Generator<Claim> {
  const lines = markdown.split('\n')
  const split = (line: string) =>
    line
      .trim()
      .replace(/^\||\|$/g, '')
      .split('|')
      .map((s) => s.trim())
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!
    if (line.includes('|') && /^\s*\|?\s*:?-{2,}:?\s*\|/.test(lines[i + 1] ?? '')) {
      const columns = split(line)
      const rows = []
      i++
      while (lines[i + 1]?.includes('|')) {
        const row = split(lines[++i]!)
        if (row.length === columns.length) rows.push(row)
      }
      yield* cells({ type: 'table', title: '', columns, rows }, '본문 표')
    } else {
      let period = ''
      for (const part of line.split(/(?<=[.!?])\s+(?!\[)/)) {
        const explicit = part.match(/\d+\s*거래일/)?.[0]
        if (explicit) period = explicit
        yield* sentence(part, /같은 기간|동일 기간|동일가중/.test(part) ? period : '')
      }
    }
  }
}

export function* claims(answer: Answer): Generator<Claim> {
  yield* prose(answer.markdown)
  for (const block of answer.blocks) {
    if (block.type === 'table') yield* cells(block, '표')
    if (block.type === 'plot') yield* cells(plotTable(block), '그래프')
    if (block.type !== 'action') continue
    for (const step of block.steps) {
      if (step.type !== 'chart') continue
      yield* anchors(step)
    }
  }
}

function* anchors(step: ChartStep): Generator<Claim> {
  for (const drawing of step.drawings) {
    if (drawing.kind === 'vertical') continue
    for (const point of [drawing.start, drawing.end]) {
      if (!point) continue
      const reading = readAmount(String(point.price) + '원')
      if (!reading) continue
      yield {
        where: '차트 도형 · ' + step.code,
        label: '표시 가격',
        metric: '표시 가격',
        drawing: true,
        reading,
        context: [step.code, step.interval ? step.interval + '봉' : '', point.date].join(' '),
      }
    }
  }
}
