import { History } from './History.tsx'
import { ModelPicker } from './ModelPicker.tsx'
import { ChartScope } from './ChartScope.tsx'
import { removeChat } from './history.ts'
import { Result } from './Results.tsx'
import { useLayoutEffect, useRef, useState } from 'react'
import { Textarea, Button, IconButton, Checkbox, FormStack, Dialog, Icon, StockSearch } from '@/ui'
import type { ViewProps } from '../workspace/commands.tsx'
import type { TabId } from '../workspace/layout.ts'
import { forget } from './reply.ts'
import { useProvider } from './useProvider.ts'
import type { ChatState } from './model.ts'
import { useChat } from './runtime.tsx'
import './chat.css'

function DeleteChat({
  state,
  update,
  close,
}: Pick<ViewProps<ChatState>, 'state' | 'update'> & { close: () => void }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [localFailed, setLocalFailed] = useState(false)
  function reset() {
    update({ ...state, questions: [], draft: '', session: undefined })
    close()
  }
  async function remove(localOnly: boolean) {
    setBusy(true)
    if (state.session && !localOnly) {
      try {
        await forget(state.session)
      } catch {
        setError(
          '호스트의 기록을 삭제하지 못했어요. 연결을 확인하거나 브라우저의 기록만 지울 수 있어요.',
        )
        setBusy(false)
        return
      }
    }
    if (state.session) {
      try {
        await removeChat(state.session)
      } catch {
        setError(
          '대화 기록 저장소에 접근할 수 없어요. 이 탭만 비우면 브라우저에 사본이 남을 수 있어요.',
        )
        setLocalFailed(true)
        setBusy(false)
        return
      }
    }
    reset()
  }
  return (
    <Dialog
      title="대화 삭제"
      close={() => {
        if (!busy) close()
      }}
    >
      <FormStack>
        <p>
          이 탭의 대화와 초안, 브라우저 대화 기록과 연결된 AI 세션을 삭제합니다. 따로 저장한
          작업공간과 보고서에는 사본이 남아요.
        </p>
        {error && <p role="alert">{error}</p>}
        <div className="row">
          <Button disabled={busy} onClick={close}>
            취소
          </Button>
          {error && (
            <Button disabled={busy} onClick={() => (localFailed ? reset() : void remove(true))}>
              {localFailed ? '이 탭만 비우기' : '브라우저 기록만 삭제'}
            </Button>
          )}
          <Button
            variant="primary"
            className="push"
            disabled={busy}
            onClick={() => void remove(localFailed)}
          >
            {busy ? '삭제 중…' : '삭제하기'}
          </Button>
        </div>
      </FormStack>
    </Dialog>
  )
}

export function ChatPanel({ id, state, update, open }: ViewProps<ChatState> & { id: TabId }) {
  const messages = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLTextAreaElement>(null)
  const stick = useRef(true)
  const { questions, stock, draft } = state
  const runtime = useChat()
  const [history, setHistory] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const { provider, state: connection, check } = useProvider()
  const [auto, setAuto] = useState(false)
  const pending = questions.at(-1)?.pending
  async function send() {
    if (!provider || pending || !draft.trim() || !(await check(provider))) return
    stick.current = true
    runtime.send(id, state, auto, provider)
    setAuto(false)
    input.current?.focus()
  }
  function compose(text: string) {
    update({ ...state, draft: text })
    input.current?.focus()
  }
  useLayoutEffect(() => {
    const el = messages.current
    if (el && stick.current) el.scrollTop = el.scrollHeight
  }, [questions])
  return (
    <div className="chat-panel">
      {history && <History id={id} close={() => setHistory(false)} />}
      {deleting && <DeleteChat state={state} update={update} close={() => setDeleting(false)} />}
      <div className="chat-tools row">
        <Button
          className="provider"
          title="AI 연결 상태 다시 확인"
          disabled={connection === 'checking'}
          onClick={() => void check()}
        >
          <span className={provider ? 'online' : ''} />
          {provider === 'codex'
            ? 'Codex'
            : provider === 'openai'
              ? 'OpenAI API · 유료'
              : (provider ??
                (connection === 'checking'
                  ? '연결 확인 중'
                  : connection === 'missing'
                    ? 'AI 미연결'
                    : '연결 확인 실패'))}
        </Button>
        {provider && (
          <ModelPicker
            key={provider}
            provider={provider}
            disabled={!!pending}
            selected={state.model?.provider === provider ? state.model.id : undefined}
            choose={(model) => update({ ...state, model })}
          />
        )}
        {!stock.quote && (
          <small>
            예시<span> 데이터</span>
          </small>
        )}
        <Button
          aria-label="새 대화"
          title="새 대화"
          className="push new-chat"
          onClick={() =>
            open({
              kind: 'chat',
              stock,
              questions: [],
              draft: '',
              origin: state.origin,
              model: state.model,
            })
          }
        >
          <Icon name="plus" size={14} />
          <span>새 대화</span>
        </Button>
        <IconButton label="대화 기록" icon="time" size={15} onClick={() => setHistory(true)} />
        <IconButton
          icon="trash"
          size={14}
          label="대화 삭제"
          disabled={!!pending || (!draft && !questions.length)}
          onClick={() => setDeleting(true)}
        />
      </div>
      <div
        className="messages"
        ref={messages}
        role="log"
        aria-label="대화"
        onScroll={(e) => {
          const el = e.currentTarget
          stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 50
        }}
      >
        {questions.length === 0 ? (
          <div className="welcome">
            <h2 className="row">
              <Icon name="chat" size={21} />
              StockDeck AI
            </h2>
            <small>질문과 분석에 필요한 화면·시세 자료를 AI에 전송해요.</small>
            <div className="chat-starters">
              <Button
                onClick={() =>
                  compose(stock.name + '의 현재 차트를 분석하고 지지선과 저항선을 그려 줘.')
                }
              >
                <Icon name="chart" size={14} />
                차트 분석
              </Button>
              <Button
                onClick={() =>
                  compose(stock.name + '의 최근 연간 실적을 표와 막대그래프로 보여 줘.')
                }
              >
                <Icon name="company" size={14} />
                실적 추이
              </Button>
              <Button
                onClick={() => compose('이 작업공간에서 사용할 수 있는 기능과 사용법을 알려 줘.')}
              >
                <Icon name="help" size={14} />
                사용법
              </Button>
            </div>
          </div>
        ) : (
          questions.map((question, i) => (
            <article className="exchange" key={i}>
              <div className="bubble">{question.text}</div>
              <div className="row bot-label">
                <img src="/stockdeck.svg" alt="" width="20" height="20" />
                <strong>StockDeck AI</strong>
                <small>{question.stock.name}</small>
                {question.model && <small title={question.model}>{question.model}</small>}
              </div>
              {!!question.sources?.length && (
                <details className="chat-sources">
                  <summary>조회 자료 {question.sources.length}건</summary>
                  {question.sources.map((source) => (
                    <div key={source}>{source}</div>
                  ))}
                </details>
              )}
              {question.pending ? (
                <p className="stream">
                  {question.partial ||
                    (question.sources?.length ? '자료 분석 중…' : '답변 준비 중…')}
                </p>
              ) : question.error ? (
                <div className="chat-error" role="alert">
                  {question.error} <Button onClick={() => compose(question.text)}>다시 작성</Button>
                </div>
              ) : question.answer ? (
                <Result id={id} item={question} />
              ) : (
                <small>이전 버전에서 저장한 질문</small>
              )}
            </article>
          ))
        )}
      </div>
      <div className="composer">
        <ChartScope state={state} update={update} />
        {(connection === 'missing' || connection === 'failed' || connection === 'changed') && (
          <div className="chat-connection" role="status">
            {connection === 'changed'
              ? 'AI 제공자가 바뀌었어요. 제공자와 모델을 확인한 뒤 다시 보내세요.'
              : connection === 'missing'
                ? 'AI가 미설정이거나 중지됐어요. 호스트에서 npm run ai를 실행하세요.'
                : 'AI 연결 상태를 확인하지 못했어요.'}
            {!provider && (
              <Button size="sm" onClick={() => void check()}>
                다시 확인
              </Button>
            )}
          </div>
        )}
        <Textarea
          variant="embedded"
          rows={1}
          maxLength={4000}
          ref={input}
          aria-label="AI 메시지"
          placeholder={stock.name + '에 대해 물어보세요'}
          value={draft}
          onChange={(e) => update({ ...state, draft: e.target.value })}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.nativeEvent.isComposing && !e.shiftKey) {
              e.preventDefault()
              void send()
            }
          }}
        />
        <div className="row">
          <StockSearch
            label="대화 종목 검색"
            stock={stock}
            onSelect={(stock) => update({ ...state, stock })}
          />
          <label
            className="auto-apply"
            title="이번 답변에 실행안이 하나면 바로 적용해요. 도형 삭제는 버튼으로만 실행해요."
          >
            <Checkbox checked={auto} onChange={(e) => setAuto(e.target.checked)} />
            바로 적용
          </label>
          {pending ? (
            <Button className="push" onClick={() => runtime.stop(id)}>
              중지
            </Button>
          ) : (
            <IconButton
              variant="primary"
              label="보내기"
              icon="send"
              className="push"
              disabled={!provider || !draft.trim()}
              onClick={() => void send()}
            />
          )}
        </div>
      </div>
    </div>
  )
}
