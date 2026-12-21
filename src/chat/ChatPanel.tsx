import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { day, percent, won } from '../market/format.ts'
import { Icon, IconButton } from '../ui/Icon.tsx'
import { Trend } from '../ui/Trend.tsx'
import { Popover } from '../ui/Popover.tsx'
import { StockSearch } from '../ui/StockSearch.tsx'
import type { ViewProps } from '../workspace/commands.tsx'
import { createPanel } from '../workspace/state.ts'
import { mentionedStock, reply } from './reply.ts'
import type { ChatState, Question } from './model.ts'
import type { Report } from './simulation.ts'
import './chat.css'

type Props = ViewProps<ChatState>
function Comparison({ report }: { report: Report }) {
  const { active, hold, strategy, fills } = report
  const diff = active.profit - hold.profit
  return (
    <>
      <p>
        최근 {report.years}년간 {strategy} 전략의 수익률이 단순 보유와{' '}
        {Math.abs(diff) < 0.005 ? (
          '같아요.'
        ) : (
          <>
            비교해 <b>{Math.abs(diff).toFixed(2)}%p</b> {diff > 0 ? '높았어요.' : '낮았어요.'}
          </>
        )}
      </p>
      <div className="comparison">
        <div className="row">
          <strong>누적 수익률</strong>
          <small className="push">{report.years}년 · 일봉</small>
        </div>
        <div className="sim-plot">
          <Trend
            label={strategy + ' 전략과 단순 보유 누적 수익률 비교'}
            lines={[
              { values: hold.curve, color: 'var(--muted)' },
              { values: active.curve, color: 'var(--accent)' },
            ]}
          />
        </div>
        <div className="row compare-key">
          <span>
            {strategy} {percent(active.profit)}
          </span>
          <span className="push">단순 보유 {percent(hold.profit)}</span>
        </div>
        <details>
          <summary>조건 및 거래 내역 · {fills.length}회 체결</summary>
          <div className="sim-info">
            <p>
              {day(report.start)} – {day(report.end)}
            </p>
            <p>
              {strategy === 'RSI'
                ? 'RSI(14)가 30 미만이면 매수, 70 초과이면 매도해요.'
                : '20일 이동평균이 60일선보다 높으면 매수, 낮으면 매도해요.'}{' '}
              다음 거래일 시가에 전액 매매하고, 마지막 종가로 평가해요. 단순 보유는 첫날 시가에
              매수해요.
            </p>
            <p>소수점 수량을 허용하고 수수료, 세금과 슬리피지는 제외한 모의 계산이에요.</p>
            <div className="row">
              <b>최대 낙폭</b>
              <span className="push">
                {strategy} {percent(active.drawdown)} · 보유 {percent(hold.drawdown)}
              </span>
            </div>
            {fills.map((fill) => (
              <div className="row trade" key={fill.time}>
                {day(fill.time)}
                <span className={fill.side === 'buy' ? 'up' : 'down'}>
                  {fill.side === 'buy' ? '매수' : '매도'}
                </span>
                <span className="push">{won(fill.price)}</span>
              </div>
            ))}
          </div>
        </details>
      </div>
    </>
  )
}

function Exchange({ question, open }: { question: Question; open: Props['open'] }) {
  const answer = useMemo(() => reply(question), [question])
  return (
    <article className="exchange">
      <div className="bubble">{question.text}</div>
      <div className="row bot-label">
        <img src="/stockdeck.svg" alt="" width="24" height="24" />
        <strong>StockDeck AI</strong>
        <small>모의 응답 · {question.stock.name}</small>
      </div>
      {answer.kind === 'simulation' ? (
        <Comparison report={answer.report} />
      ) : answer.kind === 'help' ? (
        <p>
          지금은 목데이터로 주가·재무·수급 요약과 1~5년 일봉 기반 RSI·이동평균 백테스트를 볼 수
          있어요. “최근 1년 RSI 전략을 비교해 줘”처럼 질문해 보세요.
        </p>
      ) : (
        <>
          <p>{answer.text}</p>
          <button
            className="link-btn"
            onClick={() => open(createPanel(answer.link, question.stock))}
          >
            <Icon name={answer.link} />
            {question.stock.name} {answer.link === 'company' ? '회사정보' : '차트'} 열기
          </button>
        </>
      )}
    </article>
  )
}

function Strategies({ submit }: { submit: (value: string) => void }) {
  const [years, setYears] = useState(3)
  return (
    <Popover
      label="백테스트"
      className="strategies"
      align="right"
      trigger={
        <>
          <Icon name="flask" size={15} />
          백테스트
          <Icon name="chevron" size={12} />
        </>
      }
    >
      {(close) => (
        <>
          <div className="menu-label">모의 백테스트 기간</div>
          <div className="mode-options">
            {[1, 3, 5].map((n) => (
              <button key={n} aria-pressed={n === years} onClick={() => setYears(n)}>
                {n}년
              </button>
            ))}
          </div>
          {['RSI', '이동평균'].map((name) => (
            <button
              className="menu-item"
              key={name}
              onClick={() => {
                close()
                submit('최근 ' + years + '년 ' + name + ' 전략을 백테스트해 줘.')
              }}
            >
              {name} 전략 · 단순 보유 비교
            </button>
          ))}
        </>
      )}
    </Popover>
  )
}

export function ChatPanel({ state, update, open }: Props) {
  const messages = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLTextAreaElement>(null)
  const { questions, stock, draft } = state
  function send(value: string, keepDraft = false) {
    const text = value.trim()
    if (!text) return
    const source = mentionedStock(text, stock)
    update({
      kind: 'chat',
      stock: source,
      draft: keepDraft ? draft : '',
      questions: [...questions, { stock: source, text }],
    })
    input.current?.focus()
  }
  useLayoutEffect(() => {
    const el = messages.current
    if (el && questions.length > 1) el.scrollTop = el.scrollHeight
  }, [questions.length])

  return (
    <div className="chat-panel">
      <div className="messages" ref={messages} role="log" aria-label="대화">
        {questions.length === 0 ? (
          <div className="welcome">
            <Icon name="chat" size={26} />
            <h2>무엇을 분석할까요?</h2>
            <small>목데이터를 이용한 모의 채팅이에요.</small>
            <div className="row">
              {['주가 요약', '재무 분석', '수급 현황', 'RSI 백테스트'].map((v) => (
                <button key={v} onClick={() => send(v, true)}>
                  {v}
                </button>
              ))}
            </div>
          </div>
        ) : (
          questions.map((q, i) => <Exchange key={i} question={q} open={open} />)
        )}
      </div>
      <div className="composer">
        <textarea
          rows={1}
          ref={input}
          aria-label="AI 메시지"
          placeholder="종목이나 전략에 대해 질문하세요"
          value={draft}
          onChange={(e) => update({ ...state, draft: e.target.value })}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.nativeEvent.isComposing && !e.shiftKey) {
              e.preventDefault()
              send(draft)
            }
          }}
        />
        <div className="row">
          <StockSearch
            label="대화 종목 검색"
            stock={stock}
            onSelect={(stock) => update({ ...state, stock })}
          />
          <Strategies submit={(v) => send(v, true)} />
          <IconButton
            label="보내기"
            icon="send"
            className="primary push"
            disabled={!draft.trim()}
            onClick={() => send(draft)}
          />
        </div>
      </div>
    </div>
  )
}
