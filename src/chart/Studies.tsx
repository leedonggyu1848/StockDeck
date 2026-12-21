import { useState } from 'react'
import { Icon, IconButton } from '../ui/Icon.tsx'
import { Popover } from '../ui/Popover.tsx'
import { defaultStudy, definitions, validPeriods, type Study, type Definition } from './model.ts'

type SettingsProps = {
  definition: Definition
  value: Study
  save: (s: Study) => void
  cancel: () => void
}
function Settings({ definition, value, save, cancel }: SettingsProps) {
  const [inputs, setInputs] = useState(value.periods.map(String))
  const [color, setColor] = useState(value.strokes[0]?.color ?? definition.color)
  const periods = inputs.map(Number)
  const valid = validPeriods(definition, periods)
  return (
    <form
      className="study-form"
      onSubmit={(e) => {
        e.preventDefault()
        if (valid)
          save({
            ...value,
            periods,
            strokes: value.strokes.map((s, i) => (i ? s : { ...s, color })),
          })
      }}
    >
      <div className="row">
        <b>{definition.name} 설정</b>
        <IconButton className="push" label="지표 목록" icon="close" onClick={cancel} />
      </div>
      {definition.fields.map((field, i) => (
        <label key={field}>
          {field}
          <input
            type="number"
            min={1}
            max={250}
            step={1}
            value={inputs[i]}
            required
            onChange={(e) =>
              setInputs(inputs.map((v, index) => (index === i ? e.target.value : v)))
            }
          />
        </label>
      ))}
      <label>
        기준선 색상
        <input type="color" value={color} onChange={(e) => setColor(e.target.value)} />
      </label>
      {!valid && (
        <small className="up">
          {definition.key === 'macd'
            ? '1~250 사이에서 장기 기간을 단기보다 길게 설정하세요.'
            : '1~250 사이의 정수를 입력하세요.'}
        </small>
      )}
      <div className="row">
        <button
          type="button"
          onClick={() => {
            setInputs(definition.defaults.map(String))
            setColor(definition.color)
          }}
        >
          기본값
        </button>
        <button type="submit" className="primary push" disabled={!valid}>
          적용
        </button>
      </div>
    </form>
  )
}

type Props = { studies: readonly Study[]; change: (studies: readonly Study[]) => void }
function StudyPicker({ studies, change }: Props) {
  const [edit, setEdit] = useState<Definition | null>(null)
  const current = studies.find((s) => s.key === edit?.key)
  if (edit)
    return (
      <Settings
        definition={edit}
        value={current ?? defaultStudy(edit)}
        cancel={() => setEdit(null)}
        save={(s) => {
          change(current ? studies.map((old) => (old === current ? s : old)) : [...studies, s])
          setEdit(null)
        }}
      />
    )
  return (
    <>
      <div className="menu-label">차트에 표시할 지표</div>
      {definitions.map((def) => {
        const study = studies.find((s) => s.key === def.key)
        return (
          <div key={def.key} className="row study-row">
            <button
              role="checkbox"
              aria-checked={!!study}
              aria-label={def.name}
              onClick={() =>
                change(study ? studies.filter((s) => s !== study) : [...studies, defaultStudy(def)])
              }
            >
              <span className="tick">{study && <Icon name="check" size={13} />}</span>
              <span>
                {def.name}
                <small>
                  {def.symbol} {(study?.periods ?? def.defaults).join(' · ')}
                </small>
              </span>
            </button>
            {def.fields.length > 0 && (
              <IconButton label={def.name + ' 설정'} icon="sliders" onClick={() => setEdit(def)} />
            )}
          </div>
        )
      })}
    </>
  )
}

export function Studies(props: Props) {
  return (
    <Popover
      label="보조지표"
      className="study-button"
      popupClass="study-popup"
      align="right"
      trigger={
        <>
          <Icon name="indicator" size={17} />
          보조지표 <span>{props.studies.length}</span>
          <Icon name="chevron" size={12} />
        </>
      }
    >
      {() => <StudyPicker {...props} />}
    </Popover>
  )
}
