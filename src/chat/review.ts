import { z } from 'zod'
import { maxQueries } from './protocol.ts'

// A review is computed in the browser. It is never accepted from a model.
export const citationPattern = /\[[^\]\n]*\]\(\/source\/([1-9]\d{0,2})\)/g
export function withoutCitations(text: string) {
  return text.replaceAll(citationPattern, '').trim()
}
const ref = z.int().min(1).max(maxQueries)
const total = z.int().nonnegative()
const source = z.strictObject({
  ref,
  code: z
    .string()
    .regex(/^[0-9A-Z]{6}$/)
    .optional(),
  available: z.boolean(),
  lines: z.array(z.string().max(180)).max(10),
  receipt: z
    .string()
    .regex(/^\d{14}$/)
    .optional(),
})
const check = z.strictObject({
  status: z.enum(['match', 'mismatch', 'unknown']),
  where: z.string().max(100),
  claim: z.string().max(100),
  actual: z.string().max(120).optional(),
  ref: ref.optional(),
})
export const maxExamples = 48
export const reviewSchema = z.strictObject({
  sources: z.array(source).max(maxQueries),
  match: total,
  mismatch: total,
  unknown: total,
  checks: z.array(check).max(maxExamples),
})
export type Review = z.infer<typeof reviewSchema>
export type Source = z.infer<typeof source>
export type Check = z.infer<typeof check>
