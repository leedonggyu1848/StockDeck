import { useMemo, useState } from 'react'
import { day } from '../market/format.ts'
import { marketBars, heikinAshi } from '../market/history.ts'
import { Dialog } from '../ui/Dialog.tsx'
import { StudyForm } from './studies/StudyForm.tsx'
import type { Study } from './model.ts'
import { intervals } from '../market/series.ts'
import { Icon, IconButton } from '../ui/Icon.tsx'
import { StockSearch } from '../ui/StockSearch.tsx'
import { Popover } from '../ui/Popover.tsx'
import type { ViewProps } from '../workspace/commands.tsx'
import type { Theme } from '../workspace/state.ts'
import { ChartPlot } from './ChartPlot.tsx'
import { viewport, zoom, type Viewport } from './geometry.ts'
import type { ChartState, Drawing, DrawingKind } from './model.ts'
import { Studies } from './Studies.tsx'
import './chart.css'

type Props = ViewProps<ChartState> & { theme: Theme }
const tools = {
  cursor: '커서 · 이동',
  trend: '추세선',
  horizontal: '수평선',
  square: '사각형',
  ruler: '구간 측정',
}
const empty: Drawing[] = []

export function ChartPanel({ state, update, open, theme }: Props) {
  const { stock, interval, drawings, studies } = state
  const raw = marketBars(stock, interval, state.display.adjusted)
  const bars = useMemo(
    () => (state.display.type === '하이킨 아시' ? heikinAshi(raw) : raw),
    [raw, state.display.type],
  )
  const [editor, edit] = useState<Study | null>(null)
  const [focus, focusLane] = useState('')
  function changeStudies(next: readonly Study[]) {
    if (focus && !next.some((s) => s.lane === focus && !s.hidden)) focusLane('')
    update({ ...state, studies: next })
  }
  const view = viewport(state, bars.length)
  const [tool, setTool] = useState<DrawingKind | 'cursor'>('cursor')
  const [color, setColor] = useState('#17b6aa')
  const [hidden, setHidden] = useState(false)
  const [selected, select] = useState<Drawing | null>(null)
  const [history, setHistory] = useState<(readonly Drawing[])[]>([])
  const current = useMemo(
    () => drawings.filter((d) => d.code === stock.code && d.interval === interval),
    [drawings, stock, interval],
  )

  function changeView(next: Viewport) {
    update({ ...state, count: next.count, offset: next.offset })
  }
  function cancel() {
    setTool('cursor')
    select(null)
  }
  function replace(next: readonly Drawing[]) {
    setHistory([...history.slice(-39), drawings])
    update({ ...state, drawings: next })
    cancel()
  }
  function draw(line: Drawing, original?: Drawing) {
    replace(original ? drawings.map((d) => (d === original ? line : d)) : [...drawings, line])
    select(line)
  }
  function undo() {
    const previous = history.at(-1)
    if (previous) {
      update({ ...state, drawings: previous })
      setHistory(history.slice(0, -1))
      cancel()
    }
  }
  function remove() {
    if (selected) replace(drawings.filter((d) => d !== selected))
  }
  const first = bars[bars.length - view.offset - view.count]
  const last = bars[bars.length - view.offset - 1]
  return (
    <div className="chart-panel">
      {editor && (
        <Dialog title="보조지표 편집" close={() => edit(null)}>
          <StudyForm
            value={editor}
            cancel={() => edit(null)}
            save={(s) => {
              changeStudies(studies.map((v) => (v.id === s.id ? s : v)))
              edit(null)
            }}
          />
        </Dialog>
      )}
      <div className="chart-tools row">
        <StockSearch
          label="차트 종목 검색"
          stock={stock}
          onSelect={(stock) => update({ ...state, stock, offset: 0 })}
        />
        <div className="timeframes row">
          {intervals.map((i) => (
            <button
              key={i}
              title={i + '봉'}
              aria-pressed={i === interval}
              onClick={() => update({ ...state, interval: i, offset: 0 })}
            >
              {i}
            </button>
          ))}
        </div>
        <select
          className="interval-picker"
          aria-label="봉 주기"
          value={interval}
          onChange={(e) => {
            const choice = intervals.find((i) => i === e.target.value)
            if (choice) update({ ...state, interval: choice, offset: 0 })
          }}
        >
          {intervals.map((i) => (
            <option key={i} value={i}>
              {i}봉
            </option>
          ))}
        </select>
        <span className="divider" />
        <Studies studies={studies} change={changeStudies} />
        <button
          className="ask-chart push"
          title="AI 채팅으로 분석"
          onClick={() =>
            open({
              kind: 'chat',
              stock,
              draft: '',
              questions: [{ stock, text: stock.name + '의 최근 주가 흐름을 요약해 줘.' }],
            })
          }
        >
          <Icon name="chat" />
          AI 분석
        </button>
      </div>
      <div className="chart-body">
        <div className="drawing-tools" role="toolbar" aria-label="드로잉 도구">
          {(['cursor', 'trend', 'horizontal', 'square', 'ruler'] as const).map((key) => (
            <IconButton
              key={key}
              size={18}
              label={tools[key]}
              icon={key}
              aria-pressed={tool === key}
              onClick={() => {
                setTool(tool === key ? 'cursor' : key)
                select(null)
                if (key !== 'cursor') setHidden(false)
              }}
            />
          ))}
          <hr />
          <label
            className="draw-color"
            title="도형 색상"
            style={{ color: selected?.color ?? color }}
          >
            <input
              type="color"
              aria-label="도형 색상"
              value={selected?.color ?? color}
              onChange={(e) => {
                setColor(e.target.value)
                if (selected) draw({ ...selected, color: e.target.value }, selected)
              }}
            />
          </label>
          <IconButton label="실행 취소" icon="undo" disabled={!history.length} onClick={undo} />
          <IconButton
            label={hidden ? '도형 보이기' : '도형 숨기기'}
            icon={hidden ? 'hidden' : 'eye'}
            aria-pressed={hidden}
            onClick={() => {
              cancel()
              setHidden(!hidden)
            }}
          />
          <IconButton
            label={selected ? '선택한 도형 삭제' : '현재 차트 도형 모두 삭제'}
            icon="trash"
            disabled={!current.length}
            onClick={() =>
              selected ? remove() : replace(drawings.filter((d) => !current.includes(d)))
            }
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
                  도구를 선택하고 차트를 드래그하거나 두 점을 차례로 클릭하세요. 수평선은 한 번만
                  클릭하세요.
                </p>
                <p>
                  선을 선택해 이동하거나 끝점을 끌어 조정할 수 있어요. Delete 키로 삭제하고 Esc 키로
                  해제하세요.
                </p>
              </>
            )}
          </Popover>
        </div>
        <ChartPlot
          actions={{ studies, change: changeStudies, edit, focus: focusLane }}
          focus={focus}
          {...{
            state,
            bars,
            theme,
            tool,
            color,
            selected,
            select,
            draw,
            changeView,
            cancel,
            remove,
          }}
          lines={hidden ? empty : current}
        />
      </div>
      <div className="chart-footer row">
        {[30, 60, 120, 240].map((n) => (
          <button
            key={n}
            aria-pressed={Math.min(bars.length, n) === view.count && n <= bars.length}
            disabled={n > bars.length}
            onClick={() => changeView(viewport({ count: n, offset: 0 }, bars.length))}
          >
            {n}봉
          </button>
        ))}
        <span className="divider" />
        <IconButton
          icon="minus"
          label="차트 축소"
          onClick={() => changeView(zoom(view, bars.length, 1.3, 0.5))}
        />
        <IconButton
          icon="plus"
          label="차트 확대"
          onClick={() => changeView(zoom(view, bars.length, 0.75, 0.5))}
        />
        <IconButton
          icon="reset"
          label="최신 봉으로 초기화"
          onClick={() => changeView({ count: 120, offset: 0 })}
        />
        <small className="push chart-range">
          {tool !== 'cursor'
            ? tools[tool] + ' · 차트 위를 드래그하세요'
            : first && last && day(first.time) + ' – ' + day(last.time)}
        </small>
      </div>
    </div>
  )
}
