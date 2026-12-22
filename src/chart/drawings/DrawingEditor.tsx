import { useState } from 'react'
import { won } from '../../market/format.ts'
import { isIntraday, type Bar } from '../../market/series.ts'
import { Dialog } from '../../ui/Dialog.tsx'
import { dateTime } from '../events/events.ts'
import { periodForDates } from '../analysis/stats.ts'
import { StrokeField } from '../studies/StudyForm.tsx'
import { anchorPoint } from './avwap.ts'
import { hasText, isPosition, positionResult, tools, withAnchors, type Drawing } from './model.ts'

export function DrawingEditor({
  value,
  bars,
  save,
  close,
}: {
  value: Drawing
  bars: readonly Bar[]
  save: (d: Drawing) => void
  close: () => void
}) {
  const [draft, setDraft] = useState(value)
  const format = (time: number) =>
    dateTime(time, draft.interval).replaceAll('.', '-').replace(' ', 'T')
  const [anchor, setAnchor] = useState(() => format(value.start.time))
  const period =
    draft.kind === 'avwap' ? periodForDates(bars, draft.interval, anchor, anchor) : null
  const first = period && bars[period[0]]
  const positions = isPosition(draft.kind)
  const summary = positionResult(draft)
  const canExtend = ['trend', 'ray', 'infinite', 'parallel', 'regression', 'fib'].includes(
    draft.kind,
  )
  return (
    <Dialog title={tools[draft.kind] + ' 편집'} close={close}>
      <form
        className="form-stack"
        onSubmit={(e) => {
          e.preventDefault()
          if (draft.kind !== 'avwap') save(draft)
          else if (first) save(withAnchors(draft, [anchorPoint(first)]))
        }}
      >
        {draft.kind === 'avwap' && (
          <>
            <label className="field">
              기준 봉 ({draft.interval}봉)
              <input
                type={isIntraday(draft.interval) ? 'datetime-local' : 'date'}
                aria-label="Anchored VWAP 기준 봉"
                required
                value={anchor}
                min={format(bars[0]?.time ?? 0)}
                max={format(bars.at(-1)?.time ?? 0)}
                onChange={(e) => setAnchor(e.target.value)}
              />
            </label>
            {!first && (
              <small role="alert" className="up">
                해당 시점에 시작하는 {draft.interval}봉이 없어요. 봉의 시작 시각을 선택하세요.
              </small>
            )}
            <small>
              기준 봉부터 고가·저가·종가의 평균에 거래량을 가중해 누적해요. 거래일이 바뀌어도
              이어지며 시작점을 좌우로 끌어 옮길 수 있어요.
            </small>
          </>
        )}
        {hasText(draft.kind) && (
          <textarea
            required
            autoFocus
            value={draft.text}
            maxLength={300}
            aria-label="도형 내용"
            placeholder="내용 입력"
            onChange={(e) => setDraft({ ...draft, text: e.target.value })}
          />
        )}
        {positions && (
          <>
            {(
              [
                ['start', '진입가'],
                ['end', '목표가'],
                ['stop', '손절가'],
                ['quantity', '수량 (주)'],
              ] as const
            ).map(([field, label]) => {
              const n = field === 'start' || field === 'end' ? draft[field].price : draft[field]
              return (
                <label className="field" key={field}>
                  {label}
                  <input
                    type="number"
                    required
                    min={1}
                    max={field === 'quantity' ? 100000000 : 1e15}
                    value={n || ''}
                    onChange={(e) => {
                      const v = Number(e.target.value)
                      if (field === 'start' || field === 'end')
                        setDraft({ ...draft, [field]: { ...draft[field], price: v } })
                      else setDraft({ ...draft, [field]: v })
                    }}
                  />
                </label>
              )
            })}
            {summary.valid ? (
              <small>
                손익비 {summary.ratio.toFixed(2)} · 예상 이익 {won(summary.profit)} · 예상 손실{' '}
                {won(summary.loss)}
                <br />
                거래 비용을 제외한 가상 포지션이에요.
              </small>
            ) : (
              <small className="up">
                목표가와 손절가가 진입가의 반대쪽에 오도록 조정해 주세요.
              </small>
            )}
          </>
        )}
        {['horizontal', 'price'].includes(draft.kind) && (
          <label className="field">
            가격
            <input
              type="number"
              min={1}
              max={1e15}
              required
              value={draft.start.price || ''}
              onChange={(e) =>
                setDraft({ ...draft, start: { ...draft.start, price: Number(e.target.value) } })
              }
            />
          </label>
        )}
        <StrokeField name="스타일" value={draft} change={(v) => setDraft({ ...draft, ...v })} />
        {canExtend && (
          <div className="row">
            <label className="row">
              <input
                type="checkbox"
                checked={draft.left}
                onChange={(e) => setDraft({ ...draft, left: e.target.checked })}
              />
              왼쪽 연장
            </label>
            <label className="row">
              <input
                type="checkbox"
                checked={draft.right}
                onChange={(e) => setDraft({ ...draft, right: e.target.checked })}
              />
              오른쪽 연장
            </label>
          </div>
        )}
        <label className="row">
          <input
            type="checkbox"
            checked={draft.allIntervals}
            onChange={(e) => setDraft({ ...draft, allIntervals: e.target.checked })}
          />
          모든 봉 주기에서 표시
        </label>
        <label className="row">
          <input
            type="checkbox"
            checked={draft.locked}
            onChange={(e) => setDraft({ ...draft, locked: e.target.checked })}
          />
          도형 잠금
        </label>
        <div className="form-actions">
          <button type="button" onClick={close}>
            취소
          </button>
          <button
            type="submit"
            className="primary"
            disabled={
              (draft.kind === 'avwap' && !first) ||
              (positions && !summary.valid) ||
              (hasText(draft.kind) && !draft.text.trim())
            }
          >
            적용
          </button>
        </div>
      </form>
    </Dialog>
  )
}
