import { useLayoutEffect, useRef, useState } from 'react'
import { Icon, IconButton } from '../ui/Icon.tsx'
import { StockSearch } from '../ui/StockSearch.tsx'
import type { ViewProps } from '../workspace/commands.tsx'
import { greeting, reply } from './reply.ts'
import type { ChatState, Question } from './model.ts'
import './chat.css'

export function ChatPanel({ state, update }: ViewProps<ChatState>) {
  const messages = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLTextAreaElement>(null)
  const { questions, stock, draft } = state
  const [answers, setAnswers] = useState(new Map<Question, string>())
  function send() {
    const text = draft.trim()
    if (!text) return
    const question = { stock, text }
    update({ ...state, draft: '', questions: [...questions, question] })
    setAnswers((current) => new Map(current).set(question, '…'))
    void reply()
      .catch(() => greeting)
      .then((answer) => {
        setAnswers((current) => new Map(current).set(question, answer))
      })
    input.current?.focus()
  }
  useLayoutEffect(() => {
    const el = messages.current
    if (el) el.scrollTop = el.scrollHeight
  }, [questions.length])

  return (
    <div className="chat-panel">
      <div className="messages" ref={messages} role="log" aria-label="대화">
        {questions.length === 0 ? (
          <div className="welcome">
            <Icon name="chat" size={26} />
            <h2>StockDeck AI</h2>
            <small>AI 연결 전이에요. 지금은 테스트 답변만 표시해요.</small>
          </div>
        ) : (
          questions.map((question, i) => (
            <article className="exchange" key={i}>
              <div className="bubble">{question.text}</div>
              <div className="row bot-label">
                <img src="/stockdeck.svg" alt="" width="24" height="24" />
                <strong>StockDeck AI</strong>
                <small>테스트 · {question.stock.name}</small>
              </div>
              <p>{answers.get(question) ?? greeting}</p>
            </article>
          ))
        )}
      </div>
      <div className="composer">
        <textarea
          rows={1}
          ref={input}
          aria-label="AI 메시지"
          placeholder="메시지를 입력하세요"
          value={draft}
          onChange={(e) => update({ ...state, draft: e.target.value })}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.nativeEvent.isComposing && !e.shiftKey) {
              e.preventDefault()
              send()
            }
          }}
        />
        <div className="row">
          <StockSearch
            label="대화 종목 검색"
            stock={stock}
            onSelect={(stock) => update({ ...state, stock })}
          />
          <IconButton
            label="보내기"
            icon="send"
            className="primary push"
            disabled={!draft.trim()}
            onClick={send}
          />
        </div>
      </div>
    </div>
  )
}
