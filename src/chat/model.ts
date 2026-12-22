import { findListing, type Listing } from '../market/catalog.ts'
import { isRecord } from '../validation.ts'
import { reviewSchema, type Review } from './review.ts'
import { isTabId, type TabId } from '../workspace/layout.ts'
import {
  answerSchema,
  modelChoice,
  modelId,
  reasoningEffort,
  type Effort,
  sessionSchema,
  type Answer,
  type ModelChoice,
} from './protocol.ts'

export type Question = {
  stock: Listing
  text: string
  model?: string
  effort?: Effort
  answer?: Answer
  error?: string
  sources?: readonly string[]
  review?: Review
  pending?: string
  partial?: string
}
export type ReportState = {
  kind: 'report'
  stock: Listing
  title: string
  answer: Answer
  sources: readonly string[]
  review?: Review
}
export function restoreReport(item: Record<string, unknown>, stock: Listing): ReportState | null {
  const result = answerSchema.safeParse(item.answer)
  if (
    !result.success ||
    typeof item.title !== 'string' ||
    !Array.isArray(item.sources) ||
    !item.sources.every((s) => typeof s === 'string')
  )
    return null
  const review = reviewSchema.safeParse(item.review)
  return {
    kind: 'report',
    stock,
    title: item.title,
    answer: result.data,
    sources: item.sources,
    ...(review.success && { review: review.data }),
  }
}
export type ChatState = {
  kind: 'chat'
  stock: Listing
  draft: string
  questions: readonly Question[]
  model?: ModelChoice
  session?: string
  origin?: TabId
  chartIds?: readonly TabId[]
}
export type ReplyUpdate = {
  type: 'reply'
  id: TabId
  request: string
  result:
    | { type: 'delta'; text: string }
    | { type: 'lookup'; source: string }
    | { type: 'done'; answer: Answer; session: string; sources?: string[]; review?: Review }
    | { type: 'failed'; message: string }
}
export function applyReply(state: ChatState, { request, result }: ReplyUpdate): ChatState {
  const last = state.questions.at(-1)
  if (!last || last.pending !== request) return state
  const question = { ...last }
  let session = state.session
  switch (result.type) {
    case 'delta':
      question.partial = (last.partial ?? '') + result.text
      break
    case 'lookup':
      question.sources = [...new Set([...(last.sources ?? []), result.source])]
      break
    case 'done':
      session = result.session
      question.answer = result.answer
      if (result.sources) question.sources = result.sources
      if (result.review) question.review = result.review
      break
    case 'failed':
      question.error = result.message
      break
  }
  if (result.type === 'done' || result.type === 'failed') {
    delete question.pending
    delete question.partial
  }
  const draft = result.type === 'failed' && !state.draft ? last.text : state.draft
  return { ...state, draft, session, questions: [...state.questions.slice(0, -1), question] }
}

export function restoreChat(value: Record<string, unknown>, stock: Listing): ChatState | null {
  if (typeof value.draft !== 'string' || !Array.isArray(value.questions)) return null
  const questions: Question[] = []
  for (const item of value.questions) {
    if (!isRecord(item) || typeof item.text !== 'string') return null
    const source = findListing(item.stock)
    if (!source) return null
    const question: Question = { stock: source, text: item.text }
    const model = modelId.safeParse(item.model)
    if (model.success) question.model = model.data
    const effort = reasoningEffort.safeParse(item.effort)
    if (question.model && effort.success) question.effort = effort.data
    const reply = answerSchema.safeParse(item.answer)
    if (reply.success) question.answer = reply.data
    else if (typeof item.error === 'string') question.error = item.error
    else if (item.pending) question.error = '페이지를 닫아 답변이 중단됐어요.'
    else if (item.answer) question.error = '저장한 답변을 읽을 수 없어요.'
    if (Array.isArray(item.sources))
      question.sources = item.sources.filter((x) => typeof x === 'string').slice(0, 16)
    const review = reviewSchema.safeParse(item.review)
    if (review.success && question.answer) question.review = review.data
    questions.push(question)
  }
  const session = sessionSchema.safeParse(value.session)
  const model = modelChoice.safeParse(value.model)
  return {
    kind: 'chat',
    stock,
    draft: value.draft,
    questions,
    ...(model.success ? { model: model.data } : {}),
    ...(session.success ? { session: session.data } : {}),
    ...(isTabId(value.origin) ? { origin: value.origin } : {}),
    ...(value.chartIds === undefined
      ? {}
      : {
          chartIds: Array.isArray(value.chartIds)
            ? [...new Set(value.chartIds.filter(isTabId))].slice(0, 8)
            : [],
        }),
  }
}
