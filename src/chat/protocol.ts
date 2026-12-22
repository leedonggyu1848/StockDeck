// 브라우저와 호스트가 함께 검사하는 데이터 전용 규격. CLI의 이벤트와 스레드 ID는 여기에 없다.
import { z } from 'zod'
import { intervals } from '../market/series.ts'
import { sections } from '../company/model.ts'

const code = z.string().regex(/^[0-9A-Z]{6}$/)
const title = z.string().trim().min(1).max(120)
const interval = z.enum(intervals)
const date = z.string().regex(/^\d{4}-\d\d-\d\d(T\d\d:\d\d(:\d\d)?(Z|[+-]\d\d:\d\d)?)?$/)
const price = z.number().min(1).max(1e15)
const point = z.strictObject({ date: date.nullable(), price })
const drawing = z
  .strictObject({
    kind: z.enum(['horizontal', 'trend', 'square', 'fib', 'note', 'vertical', 'ray', 'avwap']),
    start: point,
    end: point.nullable(),
    text: z.string().max(200),
  })
  .refine(
    (d) =>
      !['trend', 'square', 'fib', 'ray'].includes(d.kind) ||
      !!(d.start.date && d.end?.date && d.start.date !== d.end.date),
  )
const study = z.strictObject({
  key: z.string().regex(/^[a-zA-Z0-9]{1,32}$/),
  periods: z.array(z.number().min(0.01).max(250)).max(6),
})
const chart = z.strictObject({
  type: z.literal('chart'),
  code,
  target: z.enum(['new', 'existing']),
  interval: interval.nullable(),
  bars: z.number().int().min(1).max(5000).nullable(),
  months: z.number().int().min(1).max(120).nullable(),
  compare: z.array(z.union([code, z.enum(['KOSPI', 'KOSDAQ', 'sector'])])).max(6),
  studies: z.array(study).max(10),
  drawings: z.array(drawing).max(16),
})
const step = z.union([
  chart,
  z.strictObject({ type: z.literal('company'), code, section: z.enum(sections) }),
  z.strictObject({ type: z.literal('clearDrawings'), code }),
  z.strictObject({ type: z.literal('report') }),
  z.strictObject({
    type: z.literal('layout'),
    mode: z.enum(['arrange', 'merge', 'dark', 'light']),
  }),
])
const cell = z.union([z.string().max(500), z.number(), z.null()])
const table = z
  .strictObject({
    type: z.literal('table'),
    title,
    columns: z.array(title).min(1).max(16),
    rows: z.array(z.array(cell).max(16)).min(1).max(120),
  })
  .refine((t) => t.rows.every((row) => row.length === t.columns.length))
const plot = z
  .strictObject({
    type: z.literal('plot'),
    title,
    kind: z.enum(['line', 'bar', 'pie']),
    unit: z.string().max(20),
    labels: z.array(title).min(1).max(240),
    series: z
      .array(
        z.strictObject({
          name: title,
          values: z.array(z.number().min(-1e18).max(1e18).nullable()).max(240),
        }),
      )
      .min(1)
      .max(8),
  })
  .refine(
    (p) =>
      p.series.every(
        (s) => s.values.length === p.labels.length && s.values.some((v) => v !== null),
      ) &&
      (p.kind !== 'pie' ||
        (p.series.length === 1 &&
          p.series.every(
            (s) => s.values.every((v) => v !== null && v >= 0) && s.values.some((v) => v && v > 0),
          ))),
  )
const block = z.union([
  table,
  plot,
  z.strictObject({ type: z.literal('stock'), code }),
  z.strictObject({ type: z.literal('action'), label: title, steps: z.array(step).min(1).max(8) }),
  z.strictObject({
    type: z.literal('followUp'),
    label: title,
    question: z.string().trim().min(1).max(500),
  }),
])
export const answerSchema = z
  .strictObject({
    markdown: z.string().max(24000),
    blocks: z.array(block).max(16),
  })
  .refine((a) => a.markdown.trim().length || a.blocks.length)
export type Answer = z.infer<typeof answerSchema>
export type Block = Answer['blocks'][number]
export type Step = z.infer<typeof step>
export type ChartStep = z.infer<typeof chart>
export type Plot = z.infer<typeof plot>
export type Table = z.infer<typeof table>

export const querySchema = z.strictObject({
  kind: z.enum([
    'help',
    'status',
    'workspace',
    'studies',
    'search',
    'quote',
    'ranking',
    'valuation',
    'price',
    'orderbook',
    'chart',
    'candles',
    'financials',
    'quarters',
    'profile',
    'filings',
    'flows',
    'backtest',
  ]),
  subject: z.string().max(60),
  interval: interval.nullable(),
  count: z.number().int().min(1).max(5000).nullable(),
  until: date.nullable(),
})
export type Query = z.infer<typeof querySchema>

export const sessionSchema = z.string().regex(/^[a-f0-9]{64}$/)
const provider = z.string().regex(/^[a-z][a-z0-9-]{0,31}$/)
export const modelId = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/)
export const reasoningEffort = z.enum(['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'])
export type Effort = z.infer<typeof reasoningEffort>
export const modelChoice = z.strictObject({
  provider,
  id: modelId,
  effort: reasoningEffort.optional(),
})
export const modelsRequest = z.strictObject({ provider })
export const modelList = z
  .array(
    z.strictObject({
      id: modelId,
      name: z.string().trim().min(1).max(128),
      efforts: z.array(reasoningEffort).max(reasoningEffort.options.length).optional(),
      isDefault: z.boolean().optional(),
    }),
  )
  .max(128)
export type ModelChoice = z.infer<typeof modelChoice>
export type ModelList = z.infer<typeof modelList>
export const maxQueries = 16
export const maxPrefetch = 12
export const requestSchema = z
  .strictObject({
    provider: provider.optional(),
    prefetch: z.array(querySchema).max(maxPrefetch).optional(),
    model: modelId.optional(),
    effort: reasoningEffort.optional(),
    session: sessionSchema.nullable(),
    question: z.string().trim().min(1).max(4000),
    context: z.strictObject({
      mode: z.enum(['demo', 'live']),
      code,
      name: title,
      charts: z
        .array(
          z.strictObject({
            code,
            interval,
            source: title,
            count: z.number().int().nonnegative(),
            from: date.nullable(),
            to: date.nullable(),
            studies: z.array(title).max(12),
          }),
        )
        .max(8),
    }),
  })
  .refine((r) => !r.effort || !!r.model)
export type ChatRequest = z.infer<typeof requestSchema>
export const streamSchema = z.union([
  z.strictObject({ type: z.literal('session'), session: sessionSchema }),
  z.strictObject({ type: z.literal('delta'), text: z.string().max(24000) }),
  z.strictObject({
    type: z.literal('query'),
    id: sessionSchema,
    query: querySchema,
    ref: z.number().int().min(1).max(maxQueries).optional(),
    auto: z.boolean().optional(),
  }),
  z.strictObject({ type: z.literal('answer'), answer: answerSchema }),
  z.strictObject({ type: z.literal('error'), message: z.string().max(500) }),
])
export type StreamEvent = z.infer<typeof streamSchema>
