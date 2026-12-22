import { createContext, useContext, useState, useMemo, type ReactNode } from 'react'
import { Button, Dialog } from '@/ui'
import { receiptUrl } from '../market/api.ts'
import { findListing } from '../market/catalog.ts'
import { openChart } from './chartActions.ts'
import type { ReportState } from './model.ts'
import type { Step } from './protocol.ts'
import type { Check, Review, Source } from './review.ts'

type OpenSource = (source: Source) => void
const Citations = createContext<{ sources: Source[]; open: OpenSource } | null>(null)
const statusLabels = { match: '일치', mismatch: '불일치', unknown: '확인 필요' }

export function Citation({ number }: { number: number }) {
  const context = useContext(Citations)
  const source = context?.sources.find((item) => item.ref === number)
  if (!context || !source?.available)
    return <span className="ai-missing">[근거 {number} 미확인]</span>
  return (
    <Button
      className="ai-citation"
      aria-label={'근거 ' + number + ' 보기'}
      onClick={() => context.open(source)}
    >
      근거 {number}
    </Button>
  )
}

// Structured cells are plain text. Render only this application's source
// references there, never arbitrary Markdown or an externally supplied URL.
export function CellText({ text }: { text: string }) {
  return text
    .split(/\[[^\]\n]*\]\(\/source\/([1-9]\d{0,2})\)/g)
    .map((token, i) => (i % 2 === 1 ? <Citation key={i} number={Number(token)} /> : token))
}

function Measurement({ check }: { check: Check }) {
  return (
    <div className={'ai-measurement ' + check.status}>
      <div>
        <b>{statusLabels[check.status]}</b> · {check.where}
      </div>
      <span>{check.claim}</span>
      {check.ref && (
        <>
          <span>조회값 {check.actual}</span> <Citation number={check.ref} />
        </>
      )}
    </div>
  )
}

function Checks({ review }: { review: Review }) {
  const { match, mismatch, unknown, checks } = review
  const total = match + mismatch + unknown
  if (!total) return null
  const summary = [
    '일치 ' + match,
    mismatch ? '불일치 ' + mismatch : '',
    unknown ? '확인 필요 ' + unknown : '',
  ]
    .filter(Boolean)
    .join(' · ')
  return (
    <details className={'ai-checks' + (mismatch ? ' conflict' : '')}>
      <summary>수치 대조 · {summary}</summary>
      <div className="ai-check-list">
        <p>
          항목과 값을 인식한 부분만 조회 자료와 비교했어요. 단위 환산과 반올림을 허용하며, 근거가
          없거나 기준이 모호하면 확인이 필요해요.
        </p>
        {total > checks.length && (
          <p>
            총 {total}건 중 불일치부터 {checks.length}건을 표시해요.
          </p>
        )}
        {checks.map((check, i) => (
          <Measurement check={check} key={i} />
        ))}
      </div>
    </details>
  )
}

type Run = (steps: Step[]) => void

function SourceDialog({
  source,
  report,
  close,
  run,
}: {
  source: Source
  report: ReportState
  close: () => void
  run: Run
}) {
  const stock = findListing(source.code)
  function open(step: Step) {
    close()
    run([step])
  }
  const linked = report.review?.checks.filter((c) => c.ref === source.ref) ?? []
  return (
    <Dialog title={'근거 ' + source.ref} close={close}>
      <div className="ai-source-detail">
        <strong>{report.sources.find((label) => label.startsWith('[' + source.ref + '] '))}</strong>
        {source.lines.length > 0 && (
          <div className="ai-source-values">
            {source.lines.map((line, i) => (
              <div key={i}>{line}</div>
            ))}
          </div>
        )}
        {source.receipt && (
          <a
            className="ai-link"
            target="_blank"
            rel="noopener noreferrer"
            href={receiptUrl(source.receipt)}
          >
            최근 조회 공시 원문 · DART
          </a>
        )}
        {stock && (
          <div>
            <p>아래 화면에는 현재 자료가 표시돼요. 답변 당시 조회값과 다를 수 있어요.</p>
            <div className="ai-actions">
              <Button onClick={() => open(openChart(stock.code))}>{stock.name} 차트 열기</Button>
              <Button onClick={() => open({ type: 'company', code: stock.code, section: '개요' })}>
                회사정보 열기
              </Button>
            </div>
          </div>
        )}
        {linked.length > 0 && (
          <details open={linked.length <= 4 || linked.some((item) => item.status === 'mismatch')}>
            <summary>답변과 대조한 항목 {linked.length}건</summary>
            {linked.map((c, i) => (
              <div key={i} className={'ai-measurement ' + c.status}>
                <b>{statusLabels[c.status]}</b> · {c.where} · {c.claim}
                <span>조회값 {c.actual}</span>
              </div>
            ))}
          </details>
        )}
      </div>
    </Dialog>
  )
}

export function EvidenceView({
  report,
  run,
  children,
}: {
  report: ReportState
  run: Run
  children: ReactNode
}) {
  const [selected, setSelected] = useState<Source>()
  const { review, sources } = report
  const citations = useMemo(() => ({ sources: review?.sources ?? [], open: setSelected }), [review])
  return (
    <Citations.Provider value={citations}>
      <div className="ai-evidence">
        {sources.length > 0 && (
          <details className="chat-sources">
            <summary>조회 자료 {sources.length}건</summary>
            {sources.map((label, i) => {
              const source = citations.sources.find((item) =>
                label.startsWith('[' + item.ref + '] '),
              )
              return source?.available ? (
                <Button className="ai-source-link" key={i} onClick={() => setSelected(source)}>
                  {label}
                </Button>
              ) : (
                <div key={i}>{label}</div>
              )
            })}
          </details>
        )}
        {review && <Checks review={review} />}
      </div>
      {children}
      {selected && (
        <SourceDialog
          source={selected}
          report={report}
          close={() => setSelected(undefined)}
          run={run}
        />
      )}
    </Citations.Provider>
  )
}
