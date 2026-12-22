import { z } from 'zod'
import { answerSchema, querySchema } from '../../src/chat/protocol.ts'

/** @typedef {import('../../src/chat/protocol.ts').ChatRequest} ChatRequest */
/** @typedef {import('../../src/chat/protocol.ts').Answer} Answer */
/**
 * @template T
 * @typedef {{
 *   name: string,
 *   models: (signal: AbortSignal) => Promise<import('../../src/chat/protocol.ts').ModelList>,
 *   run: (turn: {
 *     thread: T | null, model?: string, effort?: ChatRequest['effort'], input: Pick<ChatRequest, 'question' | 'context'> & { evidence?: unknown[] }, signal: AbortSignal,
 *     query: (args: unknown) => Promise<string>, delta: (text: string) => void
 *   }) => Promise<{ thread: T, answer: Answer }>,
 *   forget: (thread: T, signal: AbortSignal) => Promise<void>
 * }} Provider
 */
// Only messages from this error class may reach a browser.
export class ChatError extends Error {}
export const modelUnavailable = '선택한 모델을 사용할 수 없어요. 모델 목록에서 다시 선택하세요.'

// Keep the provider schema small. The full constraints run both on the host and in the UI.
function jsonSchema(schema) {
  return z.toJSONSchema(schema, {
    override({ jsonSchema }) {
      delete jsonSchema.maxLength
      delete jsonSchema.minLength
      if (jsonSchema.const !== undefined) {
        jsonSchema.enum = [jsonSchema.const]
        delete jsonSchema.const
      }
    },
  })
}

export const outputSchema = jsonSchema(answerSchema)
export const lookup = {
  type: 'function',
  name: 'stockdeck_query',
  description:
    'StockDeck 읽기 전용 조회. subject는 종목명·6자리 코드 또는 검색어, 빈 문자열은 대화 종목. interval·count·until 미지정은 null. chart는 선택 차트의 화면 구간, candles는 최근 이력, backtest는 예시 전략. interval은 봉 주기, count는 봉 또는 행 수. until은 이력·실적·가치평가·공시·수급의 마지막 날짜. quote는 일봉, price는 최근 체결, orderbook은 호가. financials는 연간, quarters는 분기, valuation은 거래일별 PER·PBR·ROE 등. ranking은 최신 순위만 지원하며 subject는 선택적 KOSPI/KOSDAQ 뒤에 시가총액·거래대금·거래량·상승률·하락률 중 하나. studies의 subject는 지표명 또는 key.',
  inputSchema: jsonSchema(querySchema),
}

export { instructions } from './instructions.mjs'

export function prompt(input) {
  return JSON.stringify({
    stockdeck: input.context,
    evidence: input.evidence,
    question: input.question,
  })
}

// Only the first JSON string is provisional text. Buffer split escapes, never action payloads.
export function markdownStream(delta) {
  let pending = ''
  let started = false
  let done = false
  let size = 0
  return (chunk) => {
    if (done) return
    pending += chunk
    if (!started) {
      const prefix = /^\s*\{\s*"markdown"\s*:\s*"/.exec(pending)
      if (!prefix) {
        if (pending.length > 128) done = true
        return
      }
      started = true
      pending = pending.slice(prefix[0].length)
    }
    let i = 0
    while (i < pending.length && pending[i] !== '"') {
      const width = pending[i] !== '\\' ? 1 : pending[i + 1] === 'u' ? 6 : 2
      if (i + width > pending.length) break
      i += width
    }
    done = pending[i] === '"'
    if (i) {
      const text = JSON.parse('"' + pending.slice(0, i) + '"')
      size += text.length
      if (size > 24000) throw new ChatError('답변이 너무 길어요. 범위를 줄여 주세요.')
      delta(text)
    }
    pending = done ? '' : pending.slice(i)
  }
}
