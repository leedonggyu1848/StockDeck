import { message } from '../market/api.ts'
import { useEffect, useState } from 'react'
import { Icon, IconButton } from '../ui/Icon.tsx'
import { Popover } from '../ui/Popover.tsx'
import type { ModelChoice, ModelList } from './protocol.ts'
import { listModels } from './reply.ts'

type Props = {
  provider: string
  selected?: string
  choose: (model: ModelChoice) => void
}

function Options({ provider, selected, choose }: Props) {
  const [models, setModels] = useState<ModelList>()
  const [error, setError] = useState('')
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    const controller = new AbortController()
    void listModels(provider, controller.signal).then(
      (items) => {
        if (!controller.signal.aborted) setModels(items)
      },
      (e) => {
        if (!controller.signal.aborted) setError(message(e))
      },
    )
    return () => controller.abort()
  }, [provider, attempt])
  return (
    <>
      <div className="menu-label row">
        AI 모델 선택
        <IconButton
          className="push"
          icon="reset"
          size={14}
          label="모델 목록 새로고침"
          onClick={() => {
            setModels(undefined)
            setError('')
            setAttempt(attempt + 1)
          }}
        />
      </div>
      {error ? (
        <p role="alert">{error}</p>
      ) : !models ? (
        <p role="status">모델 불러오는 중…</p>
      ) : (
        <>
          {selected && !models.some((m) => m.id === selected) && (
            <p role="status">이전에 선택한 모델이 목록에 없어요. 다시 선택하세요.</p>
          )}
          {models.map(({ id, name }) => (
            <button
              key={id}
              className="menu-item"
              title={id}
              aria-pressed={selected === id}
              onClick={() => choose({ provider, id })}
            >
              <span>{name}</span>
              {selected === id && <Icon name="check" size={15} />}
            </button>
          ))}
          {provider === 'openai' && <p>OpenAI API 사용량은 별도 과금돼요.</p>}
        </>
      )}
    </>
  )
}

export function ModelPicker({ disabled, ...props }: Props & { disabled: boolean }) {
  return (
    <Popover
      label="AI 모델 선택"
      className="model-picker"
      popupClass="model-options"
      disabled={disabled}
      trigger={
        <>
          <span title={props.selected}>{props.selected ?? '모델 선택'}</span>
          <Icon name="chevron" size={12} />
        </>
      }
    >
      {(close) => (
        <Options
          key={props.provider}
          {...props}
          choose={(model) => {
            props.choose(model)
            close()
          }}
        />
      )}
    </Popover>
  )
}
