import { useState } from 'react'
import { IconButton } from '../../ui/Icon.tsx'
import { oneOf } from '../../validation.ts'
import {
  decimalField,
  defaultStudy,
  validPeriods,
  dashes,
  type Stroke,
  type Study,
} from './config.ts'
import { formulaError } from './formula.ts'
import { definition } from './registry.ts'

type Props = { value: Study; save: (s: Study) => void; cancel: () => void }

export function FormulaHelp() {
  return (
    <details className="hint">
      <summary>수식 작성법</summary>
      O 시가 · H 고가 · L 저가 · C 종가 · V 거래량
      <br />
      SMA, EMA, WMA, MIN, MAX, LAG는 값과 기간을 받아요. RSI(14), ABS(C - O), 산술·비교 연산과 AND,
      OR도 사용할 수 있어요.
      <br />
      예시　C &gt; SMA(C, 20) AND V &gt; SMA(V, 20) * 2
    </details>
  )
}

export function StrokeField({
  name,
  value,
  change,
}: {
  name: string
  value: Stroke
  change: (s: Stroke) => void
}) {
  return (
    <div className="stroke-row">
      <span>{name}</span>
      <input
        type="color"
        aria-label={name + ' 색상'}
        value={value.color}
        onChange={(e) => change({ ...value, color: e.target.value })}
      />
      <select
        aria-label={name + ' 굵기'}
        value={value.width}
        onChange={(e) => change({ ...value, width: Number(e.target.value) })}
      >
        {[0.5, 1, 1.5, 2, 2.5, 3, 4, 5, 6].map((n) => (
          <option key={n} value={n}>
            {n}px
          </option>
        ))}
      </select>
      <select
        aria-label={name + ' 선 모양'}
        value={value.dash}
        onChange={(e) => {
          const dash = e.target.value
          if (oneOf(dash, dashes)) change({ ...value, dash })
        }}
      >
        {dashes.map((d, i) => (
          <option key={d} value={d}>
            {['실선', '파선', '점선'][i]}
          </option>
        ))}
      </select>
      <input
        type="range"
        min="0"
        max="100"
        aria-label={name + ' 불투명도'}
        title={name + ' 불투명도 ' + Math.round(value.opacity * 100) + '%'}
        value={value.opacity * 100}
        onChange={(e) => change({ ...value, opacity: Number(e.target.value) / 100 })}
      />
    </div>
  )
}

export function StudyForm({ value, save, cancel }: Props) {
  const def = definition(value.key)
  const [inputs, setInputs] = useState(value.periods.map(String))
  const [study, setStudy] = useState(value)
  const periods = inputs.map(Number)
  const error = !validPeriods(def, periods)
    ? '기간은 1~250 사이로, 단기와 하단은 장기와 상단보다 작게 지정하세요.'
    : def.key === 'custom'
      ? formulaError(study.expression)
      : ''
  return (
    <form
      className="form-stack"
      onSubmit={(e) => {
        e.preventDefault()
        if (!error) save({ ...study, name: study.name.trim() || def.symbol, periods })
      }}
    >
      <div className="row">
        <b>{def.name} 설정</b>
        <IconButton className="push" label="설정 취소" icon="close" onClick={cancel} />
      </div>
      <label className="field">
        표시 이름
        <input
          maxLength={24}
          value={study.name}
          onChange={(e) => setStudy({ ...study, name: e.target.value })}
        />
      </label>
      {def.key === 'custom' && (
        <>
          <textarea
            aria-label="지표 수식"
            maxLength={300}
            value={study.expression}
            onChange={(e) => setStudy({ ...study, expression: e.target.value })}
          />
          <FormulaHelp />
          <label className="row">
            <input
              type="checkbox"
              checked={study.lane === 'price'}
              onChange={(e) => setStudy({ ...study, lane: e.target.checked ? 'price' : study.id })}
            />
            가격 차트에 겹치기
          </label>
        </>
      )}
      {def.fields.map((field, i) => (
        <label key={field} className="field">
          {field}
          <input
            type="number"
            required
            min={decimalField(def, i) ? 0.01 : 1}
            max={250}
            step={decimalField(def, i) ? 0.01 : 1}
            value={inputs[i]}
            onChange={(e) => setInputs(inputs.map((n, j) => (i === j ? e.target.value : n)))}
          />
        </label>
      ))}
      <div className="form-stack stroke-fields">
        <small>색상 · 굵기 · 선 모양 · 불투명도</small>
        {study.strokes.map((s, i) => (
          <StrokeField
            key={i}
            name={def.lines[i] ?? study.name}
            value={s}
            change={(next) =>
              setStudy({ ...study, strokes: study.strokes.map((v, j) => (j === i ? next : v)) })
            }
          />
        ))}
      </div>
      {error && (
        <small role="alert" className="up">
          {error}
        </small>
      )}
      <div className="row">
        <button
          type="button"
          onClick={() => {
            const base = defaultStudy(def)
            setStudy({ ...base, id: study.id, lane: study.lane, height: study.height })
            setInputs(base.periods.map(String))
          }}
        >
          기본값
        </button>
        <button type="submit" className="primary push" disabled={!!error}>
          적용
        </button>
      </div>
    </form>
  )
}
