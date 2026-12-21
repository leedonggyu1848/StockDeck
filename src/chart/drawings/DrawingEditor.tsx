import { useState } from 'react'
import { won } from '../../market/format.ts'
import { Dialog } from '../../ui/Dialog.tsx'
import { StrokeField } from '../studies/StudyForm.tsx'
import { hasText, isPosition, positionResult, tools, type Drawing } from './model.ts'

export function DrawingEditor({
  value,
  save,
  close,
}: {
  value: Drawing
  save: (d: Drawing) => void
  close: () => void
}) {
  const [d, set] = useState(value)
  const positions = isPosition(d.kind)
  const summary = positionResult(d)
  const canExtend = ['trend', 'ray', 'infinite', 'parallel', 'regression', 'fib'].includes(d.kind)
  return (
    <Dialog title={tools[d.kind] + ' 편집'} close={close}>
      <form
        className="form-stack"
        onSubmit={(e) => {
          e.preventDefault()
          save(d)
        }}
      >
        {hasText(d.kind) && (
          <textarea
            required
            autoFocus
            value={d.text}
            maxLength={300}
            aria-label="도형 내용"
            placeholder="내용 입력"
            onChange={(e) => set({ ...d, text: e.target.value })}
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
              const n = field === 'start' || field === 'end' ? d[field].price : d[field]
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
                        set({ ...d, [field]: { ...d[field], price: v } })
                      else set({ ...d, [field]: v })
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
        {['horizontal', 'price'].includes(d.kind) && (
          <label className="field">
            가격
            <input
              type="number"
              min={1}
              max={1e15}
              required
              value={d.start.price || ''}
              onChange={(e) => set({ ...d, start: { ...d.start, price: Number(e.target.value) } })}
            />
          </label>
        )}
        <StrokeField name="스타일" value={d} change={(v) => set({ ...d, ...v })} />
        {canExtend && (
          <div className="row">
            <label className="row">
              <input
                type="checkbox"
                checked={d.left}
                onChange={(e) => set({ ...d, left: e.target.checked })}
              />
              왼쪽 연장
            </label>
            <label className="row">
              <input
                type="checkbox"
                checked={d.right}
                onChange={(e) => set({ ...d, right: e.target.checked })}
              />
              오른쪽 연장
            </label>
          </div>
        )}
        <label className="row">
          <input
            type="checkbox"
            checked={d.allIntervals}
            onChange={(e) => set({ ...d, allIntervals: e.target.checked })}
          />
          모든 봉 주기에서 표시
        </label>
        <label className="row">
          <input
            type="checkbox"
            checked={d.locked}
            onChange={(e) => set({ ...d, locked: e.target.checked })}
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
            disabled={(positions && !summary.valid) || (hasText(d.kind) && !d.text.trim())}
          >
            적용
          </button>
        </div>
      </form>
    </Dialog>
  )
}
