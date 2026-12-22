import { useState } from 'react'
import type { Bar } from '../../market/series.ts'
import { Dialog } from '../../ui/Dialog.tsx'
import { IconButton } from '../../ui/Icon.tsx'
import { oneOf } from '../../validation.ts'
import { viewport } from '../geometry.ts'
import type { ChartState } from '../model.ts'
import { FormulaHelp } from '../studies/StudyForm.tsx'
import { formula, formulaError } from '../studies/formula.ts'
import { marks, samples, type Rule } from './rules.ts'

type Props = {
  chart: ChartState
  bars: readonly Bar[]
  save: (list: Rule[]) => void
  close: () => void
}
export function RuleDialog({ chart, bars, save, close }: Props) {
  const [list, setList] = useState([...chart.rules])
  const [draft, setDraft] = useState<Rule | null>(null)
  const { count, offset } = viewport(chart, bars.length)
  const error = draft ? formulaError(draft.expression) : ''
  const matched =
    draft && !error
      ? formula(draft.expression, bars)
          .slice(bars.length - count - offset, bars.length - offset)
          .filter(Boolean).length
      : 0
  function commit() {
    if (!draft || error || !draft.name.trim()) return
    const next = { ...draft, name: draft.name.trim() }
    setList(
      list.some((rule) => rule.id === draft.id)
        ? list.map((rule) => (rule.id === draft.id ? next : rule))
        : [...list, next],
    )
    setDraft(null)
  }
  return (
    <Dialog title="조건 강조" close={close}>
      {draft ? (
        <form
          className="form-stack"
          onSubmit={(e) => {
            e.preventDefault()
            commit()
          }}
        >
          <label className="field">
            조건 이름
            <input
              required
              maxLength={20}
              value={draft.name}
              onChange={(e) => setDraft({ ...draft, name: e.target.value })}
            />
          </label>
          <textarea
            maxLength={300}
            aria-label="강조 수식"
            value={draft.expression}
            onChange={(e) => setDraft({ ...draft, expression: e.target.value })}
          />
          <FormulaHelp />
          <div className="row wrap">
            <label className="row">
              표시
              <select
                value={draft.style}
                onChange={(e) => {
                  const style = e.target.value
                  if (oneOf(style, marks)) setDraft({ ...draft, style })
                }}
              >
                {marks.map((style) => (
                  <option key={style}>{style}</option>
                ))}
              </select>
            </label>
            <label className="row push">
              강조 색상
              <input
                type="color"
                value={draft.color}
                onChange={(e) => setDraft({ ...draft, color: e.target.value })}
              />
            </label>
          </div>
          {error ? (
            <small role="alert" className="up">
              {error}
            </small>
          ) : (
            <small>
              현재 구간 {count}개 봉 중 {matched}개가 일치해요.
            </small>
          )}
          <div className="form-actions">
            <button type="button" onClick={() => setDraft(null)}>
              취소
            </button>
            <button type="submit" className="primary" disabled={!!error || !draft.name.trim()}>
              목록에 반영
            </button>
          </div>
        </form>
      ) : (
        <div className="form-stack">
          <small>
            시가·고가·저가·종가·거래량 수식을 설정하세요. 같은 봉에 여러 캔들 색이 겹치면 마지막
            조건의 색이 적용돼요.
          </small>
          <div className="row wrap">
            {samples.map((rule) => (
              <button key={rule.id} onClick={() => setDraft({ ...rule, id: crypto.randomUUID() })}>
                + {rule.name}
              </button>
            ))}
          </div>
          {list.map((rule) => (
            <div className="row rule-item" key={rule.id}>
              <input
                type="checkbox"
                checked={rule.enabled}
                aria-label={rule.name + ' 사용'}
                onChange={() =>
                  setList(list.map((v) => (v === rule ? { ...v, enabled: !v.enabled } : v)))
                }
              />
              <div className="flex-input">
                <b style={{ color: rule.color }}>{rule.name}</b> · {rule.style}
                <small>{rule.expression}</small>
              </div>
              <IconButton
                icon="sliders"
                label={rule.name + ' 편집'}
                onClick={() => setDraft(rule)}
              />
              <IconButton
                icon="trash"
                label={rule.name + ' 삭제'}
                onClick={() => setList(list.filter((v) => v !== rule))}
              />
            </div>
          ))}
          <div className="form-actions">
            <button
              onClick={() =>
                setDraft({
                  id: crypto.randomUUID(),
                  name: '',
                  expression: 'C > SMA(C, 20)',
                  enabled: true,
                  color: '#9979ff',
                  style: '배경',
                })
              }
            >
              직접 만들기
            </button>
            <button
              className="primary push"
              onClick={() => {
                save(list)
                close()
              }}
            >
              적용
            </button>
          </div>
        </div>
      )}
    </Dialog>
  )
}
