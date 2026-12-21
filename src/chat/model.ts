import { findListing, type Listing } from '../market/catalog.ts'
import { isRecord } from '../validation.ts'

export type Question = { stock: Listing; text: string }
export type ChatState = {
  kind: 'chat'
  stock: Listing
  draft: string
  questions: readonly Question[]
}

export function restoreChat(value: Record<string, unknown>, stock: Listing): ChatState | null {
  if (typeof value.draft !== 'string' || !Array.isArray(value.questions)) return null
  const questions: Question[] = []
  for (const item of value.questions) {
    if (!isRecord(item) || typeof item.text !== 'string') return null
    const source = findListing(item.stock)
    if (!source) return null
    questions.push({ stock: source, text: item.text })
  }
  return { kind: 'chat', stock, draft: value.draft, questions }
}
