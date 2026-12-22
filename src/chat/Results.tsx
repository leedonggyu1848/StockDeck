import { lazy, memo, Suspense } from 'react'
import type { Question, ReportState } from './model.ts'
import type { TabId } from '../workspace/layout.ts'
import { useChat } from './runtime.tsx'

const AnswerView = lazy(() => import('./Answer.tsx'))

export const Result = memo(function Result({
  id,
  item,
}: {
  id: TabId
  item: Question | ReportState
}) {
  const runtime = useChat()
  if (!item.answer) return null
  const standalone = 'kind' in item
  const report: ReportState = standalone
    ? item
    : {
        kind: 'report',
        stock: item.stock,
        title: item.text,
        answer: item.answer,
        sources: item.sources ?? [],
      }
  const content = (
    <Suspense fallback={<div className="stream">{item.answer.markdown}</div>}>
      <AnswerView
        report={report}
        run={(steps) => void runtime.apply(id, steps, report)}
        compose={standalone ? undefined : (text) => runtime.compose(id, text)}
      />
    </Suspense>
  )
  if (!standalone) return content
  return (
    <div className="ai-report">
      <article>
        <small>
          {report.stock.name} · {report.stock.quote ? 'AI 보고서' : '예시 데이터 · AI 보고서'}
        </small>
        <h2>{report.title}</h2>
        {report.sources.length > 0 && <small>{report.sources.join(' / ')}</small>}
        {content}
      </article>
    </div>
  )
})
