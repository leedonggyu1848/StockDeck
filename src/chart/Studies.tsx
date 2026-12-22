import { isStudyAvailable } from './studies/availability.ts'
import { hasToss } from '../market/data.ts'
import { live } from '../market/mode.ts'
import { useState } from 'react'
import { Icon, IconButton } from '../ui/Icon.tsx'
import { Popover } from '../ui/Popover.tsx'
import { Presets, useLocal } from '../ui/presets.tsx'
import { copyStudy, defaultStudy, readStudies, studyCaption, type Study } from './studies/config.ts'
import { categories, definition, definitions, type StudyId } from './studies/registry.ts'
import { StudyForm } from './studies/StudyForm.tsx'
import { studyTemplates } from './studies/templates.ts'
import { studyGroups } from './studies/lanes.ts'
import './studies/studies.css'

type Props = { studies: readonly Study[]; change: (studies: readonly Study[]) => void }
type PickerProps = Props & { selectVwap: () => void }
type ManageProps = Props & { edit: (s: Study) => void }
function StudyList({ studies, change, edit }: ManageProps) {
  const groups = studyGroups(studies)
  function move(i: number, delta: number) {
    const all = [...studies]
    const item = all.splice(i, 1)[0]
    if (item) all.splice(i + delta, 0, item)
    change(all)
  }
  function patch(s: Study, update: Partial<Study>) {
    change(studies.map((item) => (item.id === s.id ? { ...s, ...update } : item)))
  }
  return (
    <>
      {!studies.length && <p className="empty-message">추가한 지표가 없어요.</p>}
      {studies.map((s, i) => {
        const title = studyCaption(s)
        return (
          <div key={s.id} className="active-study">
            <div className="row">
              <IconButton
                icon={s.hidden ? 'hidden' : 'eye'}
                label={title + (s.hidden ? ' 표시' : ' 숨기기')}
                onClick={() => patch(s, { hidden: !s.hidden })}
              />
              <b className="flex-input" title={definition(s.key).name}>
                {title}
              </b>
              <IconButton
                icon="up"
                label={title + ' 위로'}
                disabled={i === 0}
                onClick={() => move(i, -1)}
              />
              <IconButton
                icon="down"
                label={title + ' 아래로'}
                disabled={i === studies.length - 1}
                onClick={() => move(i, 1)}
              />
              <IconButton icon="sliders" label={title + ' 설정'} onClick={() => edit(s)} />
              <IconButton
                icon="duplicate"
                label={title + ' 복제'}
                onClick={() => change([...studies, copyStudy(s)])}
              />
              <IconButton
                icon="close"
                label={title + ' 삭제'}
                onClick={() => change(studies.filter((x) => x !== s))}
              />
            </div>
            {s.lane !== 'price' && (
              <select
                className="input"
                aria-label={title + ' 표시 창'}
                value={s.lane}
                onChange={(e) => {
                  const lane = e.target.value || crypto.randomUUID()
                  patch(s, { lane, height: groups.get(lane)?.[0]?.height ?? 0 })
                }}
              >
                {!groups.has(s.lane) && <option value={s.lane}>숨긴 창</option>}
                {[...groups].map(([id, items], index) => (
                  <option key={id} value={id}>
                    {index + 1}번 창 · {items.map(studyCaption).join(' / ')}
                  </option>
                ))}
                <option value="">독립 창으로 분리</option>
              </select>
            )}
          </div>
        )
      })}
      {groups.size > 0 && (
        <small className="hint">
          같은 창을 선택하면 각 지표를 고유 범위로 겹쳐 그려요. 오른쪽 눈금은 첫 지표 기준이에요.
        </small>
      )}
    </>
  )
}

function favoriteIds(data: unknown): StudyId[] {
  return definitions
    .filter((def) => Array.isArray(data) && data.includes(def.key))
    .map((def) => def.key)
}

function StudyTemplates({ studies, change }: Props) {
  const [warning, setWarning] = useState('')
  const context = { live, hasToss }
  function apply(list: readonly Study[]) {
    const unavailable = list
      .map((item) => definition(item.key))
      .find((def) => !isStudyAvailable(def, context))
    if (unavailable) {
      setWarning(
        '현재 연결에서 ' + unavailable.name + ' 지표를 사용할 수 없어 템플릿을 적용하지 않았어요.',
      )
      return
    }
    change(list)
  }
  return (
    <>
      {warning && <p role="alert">{warning}</p>}
      <Presets<readonly Study[]>
        label="지표 템플릿"
        storageKey="orbit.studies.templates"
        current={studies}
        decode={readStudies}
        defaults={studyTemplates(context)}
        apply={apply}
      />
    </>
  )
}

function StudyPicker({ studies, change, selectVwap }: PickerProps) {
  const [edit, setEdit] = useState<Study | null>(null)
  const [tab, setTab] = useState('지표 찾기')
  const [query, setQuery] = useState('')
  const [category, setCategory] = useState('전체')
  const { value: stars, save, error } = useLocal('orbit.studies.favorites', favoriteIds)
  if (edit)
    return (
      <div className="study-main">
        <StudyForm
          value={edit}
          cancel={() => setEdit(null)}
          save={(s) => {
            change(
              studies.some((x) => s.id === x.id)
                ? studies.map((x) => (s.id === x.id ? s : x))
                : [...studies, s],
            )
            setEdit(null)
          }}
        />
      </div>
    )
  const clean = (s: string) => s.toLowerCase().replaceAll(/\s/g, '')
  const matches = definitions.filter(
    (d) =>
      isStudyAvailable(d, { live, hasToss }) &&
      (category === '전체' ||
        category === d.category ||
        (category === '즐겨찾기' && stars.includes(d.key))) &&
      clean([d.symbol, d.name, d.key, d.category].join(' ')).includes(clean(query)),
  )
  const showVwap =
    (category === '전체' || category === '거래량') &&
    clean('Anchored VWAP AVWAP 앵커드 VWAP 기준점 거래량 가중평균가격').includes(clean(query))
  return (
    <>
      <div className="dialog-tabs">
        {['지표 찾기', '사용 중', '템플릿'].map((t) => (
          <button key={t} aria-pressed={tab === t} onClick={() => setTab(t)}>
            {t}
            {t === '사용 중' ? ' ' + studies.length : ''}
          </button>
        ))}
      </div>
      {tab === '지표 찾기' ? (
        <>
          <div className="row study-search">
            <input
              className="input flex-input"
              aria-label="지표 검색"
              type="search"
              placeholder="이름 또는 약어로 검색"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            <select
              className="input"
              aria-label="지표 분류"
              value={category}
              onChange={(e) => setCategory(e.target.value)}
            >
              {['전체', '즐겨찾기', ...categories].map((t) => (
                <option key={t} value={t}>
                  {live && !hasToss && t === '수급' ? '거래대금' : t}
                </option>
              ))}
            </select>
          </div>
          {live && hasToss && category === '수급' && (
            <small className="hint">
              토스증권 일별 자료 · 순매수와 신용융자는 주 단위예요. 프로그램은 KRX 기준이며 분봉에는
              전 거래일 수급을 표시해요.
            </small>
          )}
          {error && <small role="alert">즐겨찾기를 저장하지 못했어요.</small>}
          <div className="study-list">
            {!matches.length && !showVwap && (
              <div className="empty-message">
                {category === '즐겨찾기'
                  ? '별표를 눌러 자주 쓰는 지표를 모아 보세요.'
                  : '일치하는 지표가 없어요.'}
              </div>
            )}
            {matches.map((def) => {
              const active = studies.filter((s) => s.key === def.key)
              const study = active[0]
              const starred = stars.includes(def.key)
              const fresh = defaultStudy(def)
              function add() {
                const next = study ? copyStudy(fresh) : fresh
                if (def.key === 'custom') setEdit(next)
                else change([...studies, next])
              }
              return (
                <div key={def.key} className="row study-row">
                  <IconButton
                    className="favorite"
                    size={15}
                    label={def.name + ' 즐겨찾기'}
                    icon="star"
                    aria-pressed={starred}
                    onClick={() =>
                      save(starred ? stars.filter((x) => x !== def.key) : [...stars, def.key])
                    }
                  />
                  <button
                    role="checkbox"
                    aria-checked={!!study}
                    aria-label={def.name}
                    onClick={() =>
                      study ? change(studies.filter((s) => s.key !== def.key)) : add()
                    }
                  >
                    <span className="tick">{study && <Icon name="check" size={13} />}</span>
                    <span>
                      {def.name}
                      {active.length > 1 && ' ×' + active.length}
                      <small>
                        {def.symbol} {(study?.periods ?? def.defaults).join(' · ')}
                      </small>
                    </span>
                  </button>
                  <IconButton
                    label={def.name + ' 설정'}
                    icon="sliders"
                    onClick={() => setEdit(study ?? fresh)}
                  />
                  <IconButton label={def.name + ' 추가'} icon="plus" onClick={add} />
                </div>
              )
            })}
            {showVwap && (
              <button className="menu-item avwap-picker" onClick={selectVwap}>
                <Icon name="avwap" size={18} />
                <span>
                  Anchored VWAP
                  <small>차트에서 시작 봉 선택 · 도형으로 저장</small>
                </span>
                <Icon name="forward" size={14} />
              </button>
            )}
          </div>
        </>
      ) : tab === '사용 중' ? (
        <div className="study-main study-list">
          <StudyList studies={studies} change={change} edit={setEdit} />
        </div>
      ) : (
        <div className="study-main">
          <StudyTemplates
            studies={studies}
            change={(list) => {
              change(list)
              setTab('사용 중')
            }}
          />
        </div>
      )}
    </>
  )
}

export function Studies({ selectVwap, ...props }: PickerProps) {
  return (
    <Popover
      label="보조지표"
      className="study-button"
      popupClass="study-popup"
      align="right"
      trigger={
        <>
          <Icon name="indicator" size={17} />
          <em>보조지표</em> <span>{props.studies.length}</span>
          <Icon name="chevron" size={12} />
        </>
      }
    >
      {(close) => (
        <StudyPicker
          {...props}
          selectVwap={() => {
            selectVwap()
            close()
          }}
        />
      )}
    </Popover>
  )
}
