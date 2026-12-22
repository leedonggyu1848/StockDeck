import { message } from '../market/api.ts'
import { useEffect, useState } from 'react'
import { IconButton, MenuItem, Icon, Popover } from '@/ui'
import { reasoningEffort, type Effort, type ModelChoice, type ModelList } from './protocol.ts'
import { listModels } from './reply.ts'

export const effortLabels: Record<Effort, string> = {
  none: '없음',
  minimal: '최소',
  low: '낮음',
  medium: '보통',
  high: '높음',
  xhigh: '매우 높음',
  max: '최대',
}

type Props = {
  selected?: ModelChoice
  choose: (model: ModelChoice) => void
}

function EffortOptions({
  model,
  provider,
  selected,
  choose,
}: Props & {
  model?: ModelList[number]
  provider: string
}) {
  if (!model)
    return (
      <p role="status">
        {selected
          ? '이전에 선택한 모델이 목록에 없어요. 다시 선택하세요.'
          : '먼저 모델을 선택하세요.'}
      </p>
    )
  const levels = model.efforts ?? (provider === 'openai' ? reasoningEffort.options : [])
  return (
    <>
      <p>{model.name}</p>
      {selected?.effort && !levels.includes(selected.effort) && (
        <p role="status">기존 추론 강도를 더 이상 지원하지 않아요. 다시 선택하세요.</p>
      )}
      <MenuItem aria-pressed={!selected?.effort} onClick={() => choose({ provider, id: model.id })}>
        기본
        {!selected?.effort && <Icon name="check" size={15} />}
      </MenuItem>
      {levels.map((effort) => (
        <MenuItem
          key={effort}
          aria-pressed={selected?.effort === effort}
          onClick={() => choose({ provider, id: model.id, effort })}
        >
          <span>
            {effortLabels[effort]} <small>{effort}</small>
          </span>
          {selected?.effort === effort && <Icon name="check" size={15} />}
        </MenuItem>
      ))}
      {!levels.length ? (
        <p>이 모델에서 선택 가능한 추론 강도가 없어요.</p>
      ) : provider === 'openai' ? (
        <p>API 모델마다 지원하는 강도가 달라요. 오류가 나면 기본을 선택하세요.</p>
      ) : (
        <p>강도가 높을수록 응답 시간과 사용량이 늘어날 수 있어요.</p>
      )}
    </>
  )
}

function Options({
  provider,
  selected,
  choose,
  effortMenu,
  cached,
  remember,
}: Props & {
  provider: string
  effortMenu: boolean
  cached?: ModelList
  remember: (items: ModelList) => void
}) {
  const [models, setModels] = useState<ModelList | undefined>(cached)
  const [error, setError] = useState('')
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    if (models) return
    const controller = new AbortController()
    void listModels(provider, controller.signal).then(
      (items) => {
        if (!controller.signal.aborted) {
          setModels(items)
          remember(items)
        }
      },
      (e) => {
        if (!controller.signal.aborted) setError(message(e))
      },
    )
    return () => controller.abort()
  }, [provider, attempt, models, remember])
  return (
    <>
      <div className="menu-label row">
        {effortMenu ? '추론 강도' : 'AI 모델 선택'}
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
      ) : effortMenu ? (
        <EffortOptions
          model={models.find((m) => (selected ? m.id === selected.id : m.isDefault))}
          provider={provider}
          selected={selected}
          choose={choose}
        />
      ) : (
        <>
          {selected && !models.some((m) => m.id === selected.id) && (
            <p role="status">이전에 선택한 모델이 목록에 없어요. 다시 선택하세요.</p>
          )}
          {models.map(({ id, name, efforts }) => (
            <MenuItem
              key={id}
              title={id}
              aria-pressed={selected?.id === id}
              onClick={() =>
                choose({
                  provider,
                  id,
                  effort:
                    selected?.effort &&
                    (efforts?.includes(selected.effort) ||
                      (provider === 'openai' && selected.id === id))
                      ? selected.effort
                      : undefined,
                })
              }
            >
              <span>{name}</span>
              {selected?.id === id && <Icon name="check" size={15} />}
            </MenuItem>
          ))}
          {provider === 'openai' && <p>OpenAI API 사용량은 별도 과금돼요.</p>}
        </>
      )}
    </>
  )
}

export function ModelPicker({
  provider,
  disabled,
  selected,
  choose,
}: Props & { provider?: string; disabled: boolean }) {
  const [cached, setCached] = useState<ModelList>()
  return (
    <div className="model-controls">
      {(['model', 'effort'] as const).map((kind) => {
        const effortMenu = kind === 'effort'
        return (
          <Popover
            key={kind}
            label={effortMenu ? '추론 강도 선택' : 'AI 모델 선택'}
            className={effortMenu ? 'effort-picker' : 'model-picker'}
            popupClass="model-options"
            align="right"
            disabled={!provider || disabled}
            trigger={
              <>
                {effortMenu ? (
                  <span>추론 {selected?.effort ? effortLabels[selected.effort] : '기본'}</span>
                ) : (
                  <span title={selected?.id}>{selected?.id ?? '모델 선택'}</span>
                )}
                <Icon name="chevron" size={12} />
              </>
            }
          >
            {(close) =>
              provider && (
                <Options
                  provider={provider}
                  selected={selected}
                  effortMenu={effortMenu}
                  cached={effortMenu ? cached : undefined}
                  remember={setCached}
                  choose={(model) => {
                    if (!effortMenu || selected || model.effort) choose(model)
                    close()
                  }}
                />
              )
            }
          </Popover>
        )
      })}
    </div>
  )
}
