import { day } from '../../market/format.ts'
import { Dialog } from '../../ui/Dialog.tsx'
import { Icon, IconButton } from '../../ui/Icon.tsx'
import { Popover } from '../../ui/Popover.tsx'
import { DrawingEditor } from './DrawingEditor.tsx'
import { anchorCaption } from './avwap.ts'
import type { DrawingController } from './useDrawings.ts'
import { tools, type DrawingKind } from './model.ts'
import './drawings.css'

const groups = [
  ['선 · 채널', ['trend', 'ray', 'infinite', 'horizontal', 'vertical', 'parallel', 'regression']],
  ['피보나치', ['fib', 'extension', 'zones']],
  ['도형 · 그리기', ['square', 'circle', 'triangle', 'polygon', 'pen', 'brush', 'highlight']],
  ['주석', ['text', 'note', 'bubble', 'price']],
  ['측정 · 포지션', ['avwap', 'ruler', 'long', 'short']],
  ['파동 · 패턴', ['elliott', 'correction', 'abcd']],
] as const satisfies readonly (readonly [string, readonly DrawingKind[]])[]
const direct = [
  'cursor',
  'trend',
  'horizontal',
  'avwap',
  'square',
  'pen',
  'text',
  'ruler',
  'range',
] as const

function Layers({ d }: { d: DrawingController }) {
  const { current, selected } = d
  return (
    <Dialog title="도형 레이어" close={() => d.showLayers(false)}>
      <div className="form-stack">
        <small>현재 차트의 도형이에요. 목록 위쪽 도형이 앞에 표시돼요.</small>
        {current.some((s) => s.origin === 'ai' && !s.locked) && (
          <button
            className="menu-item"
            onClick={() => d.remove(current.filter((s) => s.origin === 'ai'))}
          >
            <Icon name="trash" />
            잠금 해제된 AI 도형 삭제
          </button>
        )}
        {!current.length && <div className="empty-message">그려진 도형이 없어요.</div>}
        {current.toReversed().map((s, i) => {
          const title = tools[s.kind] + ' ' + (current.length - i)
          return (
            <div className="layer-row row" key={s.id}>
              <button
                className="flex-input"
                aria-pressed={selected.includes(s)}
                onClick={() => {
                  d.selectOne(s)
                  d.showLayers(false)
                }}
              >
                <i style={{ background: s.color }} />
                {s.origin === 'ai' && <small>AI</small>}
                {s.kind === 'avwap' ? (
                  anchorCaption(s)
                ) : (
                  <>
                    {title}
                    <small>{day(s.start.time).slice(5)}</small>
                  </>
                )}
              </button>
              <IconButton
                icon="up"
                label={title + ' 앞으로'}
                disabled={!i}
                onClick={() => d.reorder(s, 1)}
              />
              <IconButton
                icon="down"
                label={title + ' 뒤로'}
                disabled={i === current.length - 1}
                onClick={() => d.reorder(s, -1)}
              />
              <IconButton
                icon={s.hidden ? 'hidden' : 'eye'}
                label={title + (s.hidden ? ' 표시' : ' 숨기기')}
                onClick={() => d.patch([s], { hidden: !s.hidden })}
              />
              <IconButton
                icon={s.locked ? 'lock' : 'unlock'}
                label={title + (s.locked ? ' 잠금 해제' : ' 잠금')}
                onClick={() => d.patch([s], { locked: !s.locked })}
              />
              <IconButton
                icon="sliders"
                label={title + ' 편집'}
                disabled={s.locked}
                onClick={() => {
                  d.showLayers(false)
                  d.edit(s)
                }}
              />
              <IconButton
                icon="trash"
                label={title + ' 삭제'}
                disabled={s.locked}
                onClick={() => d.remove([s])}
              />
            </div>
          )
        })}
      </div>
    </Dialog>
  )
}

export function DrawingToolbar({ d }: { d: DrawingController }) {
  const { tool, selected, prefs, history } = d
  const item = selected.at(-1)
  const color = item?.color ?? d.color
  const locked = selected.some((v) => v.locked)
  const custom = !direct.some((key) => key === tool)
  return (
    <>
      {d.layers && <Layers d={d} />}
      {d.editor && (
        <DrawingEditor
          value={d.editor}
          bars={d.editorBars}
          save={d.save}
          close={() => d.edit(null)}
        />
      )}
      <div className="drawing-tools" role="toolbar" aria-label="드로잉 도구">
        {direct.map((key) => (
          <IconButton
            key={key}
            icon={key}
            size={18}
            label={tools[key]}
            aria-pressed={key === tool}
            onClick={() => d.choose(key === tool ? 'cursor' : key)}
          />
        ))}
        <Popover
          label="모든 드로잉 도구"
          className={'icon-btn' + (custom ? ' custom-active' : '')}
          trigger={<Icon name="more" size={21} />}
          popupClass="drawing-library"
        >
          {(close) => (
            <div className="draw-grid">
              {groups.map(([title, keys]) => (
                <section key={title}>
                  <div className="menu-label">{title}</div>
                  {keys.map((key) => (
                    <button
                      className="menu-item"
                      key={key}
                      aria-pressed={tool === key}
                      onClick={() => {
                        d.choose(key === tool ? 'cursor' : key)
                        close()
                      }}
                    >
                      {tools[key]}
                      {tool === key && <Icon name="check" size={13} />}
                    </button>
                  ))}
                </section>
              ))}
            </div>
          )}
        </Popover>
        <hr />
        <label className="draw-color" title="도형 색상" style={{ color }}>
          <input
            type="color"
            aria-label="도형 색상"
            value={color}
            onChange={(e) => d.paint(e.target.value)}
          />
        </label>
        <IconButton
          icon="magnet"
          label="시가·고가·저가·종가 자석"
          aria-pressed={prefs.magnet}
          onClick={() => d.changePrefs({ magnet: !prefs.magnet })}
        />
        <IconButton
          label="실행 취소"
          icon="undo"
          disabled={!history.past.length}
          onClick={() => d.travel(false)}
        />
        <IconButton
          label="다시 실행"
          icon="redo"
          disabled={!history.future.length}
          onClick={() => d.travel(true)}
        />
        <IconButton label="도형 레이어" icon="layers" onClick={() => d.showLayers(true)} />
        <IconButton
          label={prefs.hidden ? '도형 보이기' : '도형 숨기기'}
          icon={prefs.hidden ? 'hidden' : 'eye'}
          aria-pressed={prefs.hidden}
          onClick={() => {
            d.cancel()
            d.changePrefs({ hidden: !prefs.hidden })
          }}
        />
        <IconButton
          label={item ? '선택한 도형 삭제' : '현재 차트 도형 모두 삭제'}
          icon="trash"
          disabled={!(item ? selected : d.current).some((v) => !v.locked)}
          onClick={() => d.remove(item ? selected : d.current)}
        />
        <Popover
          label="그리기 도움말"
          className="icon-btn tool-help"
          trigger={<Icon name="help" />}
          popupClass="help"
        >
          {() => (
            <>
              <b>드로잉 도구</b>
              <p>
                선을 드래그하거나 지점을 차례로 찍으세요. 다각형은 더블클릭이나 Enter 키로 완성해요.
                같은 도구로 계속 그릴 수 있어요. Esc를 누르거나 커서 도구를 선택하면 이동 모드로
                돌아가요.
              </p>
              <p>
                Shift를 누르고 도형을 클릭해 여러 개를 선택하고, 선이나 끝점을 끌어 옮기세요. 자석은
                가장 가까운 시가·고가·저가·종가에 맞춰요.
              </p>
              <p>
                Ctrl / ⌘ + C, V, D로 복사·붙여넣기·복제, Z와 Shift + Z로 실행 취소·재실행, Delete로
                삭제할 수 있어요.
              </p>
              <p>
                가격·시간 축을 끌어 확대하고 축을 더블클릭하면 초기화돼요. 차트를 우클릭해 해당
                가격과 날짜의 작업을 선택하세요.
              </p>
            </>
          )}
        </Popover>
      </div>
      {item && (
        <div
          className="drawing-selection row"
          role="group"
          aria-label={selected.length > 1 ? '선택한 도형 편집' : tools[item.kind] + ' 편집'}
        >
          <span className={selected.length > 1 ? '' : 'drawing-name'}>
            {selected.length > 1 ? selected.length + '개' : tools[item.kind]}
          </span>
          {selected.length === 1 && (
            <IconButton
              label="선택 도형 편집"
              icon="sliders"
              disabled={locked}
              onClick={() => d.edit(item)}
            />
          )}
          <IconButton
            icon={locked ? 'lock' : 'unlock'}
            label={locked ? '도형 잠금 해제' : '도형 잠금'}
            onClick={() => d.patch(selected, { locked: !locked })}
          />
          <IconButton label="도형 복제" icon="duplicate" onClick={() => d.duplicate()} />
          <IconButton label="도형 선택 해제" icon="close" onClick={() => d.select([])} />
        </div>
      )}
    </>
  )
}
