import { useEffect, useMemo, useRef, useState } from 'react'
import {
  ChartHeader,
  ChartFooter,
  ContextMenu,
  type ChartSheet,
  type ChartTarget,
} from './ChartControls.tsx'
import { ChartSettings, JumpDate, SavedCharts } from './ChartSettings.tsx'
import type { ViewChange } from './navigation.ts'
import { autoPrice } from './options.ts'
import { marketBars, heikinAshi } from '../market/history.ts'
import { Dialog } from '../ui/Dialog.tsx'
import { StudyForm } from './studies/StudyForm.tsx'
import type { Study } from './model.ts'

import { Icon, IconButton } from '../ui/Icon.tsx'

import { Popover } from '../ui/Popover.tsx'
import type { ViewProps } from '../workspace/commands.tsx'
import type { Theme } from '../workspace/state.ts'
import { ChartPlot } from './ChartPlot.tsx'
import { viewport, atDate } from './geometry.ts'
import type { ChartState, Drawing, DrawingKind } from './model.ts'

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

  const container = useRef<HTMLDivElement>(null)
  const image = useRef<() => void>(null)
  const [sheet, show] = useState<ChartSheet | null>(null)
  const [context, menu] = useState<ChartTarget | null>(null)
  const [full, setFull] = useState(false)
  const [failure, setFailure] = useState('')
  useEffect(() => {
    const sync = () => setFull(document.fullscreenElement === container.current)
    document.addEventListener('fullscreenchange', sync)
    return () => document.removeEventListener('fullscreenchange', sync)
  }, [])
  async function toggleFull() {
    try {
      if (document.fullscreenElement) await document.exitFullscreen()
      else await container.current?.requestFullscreen()
    } catch {
      setFailure('브라우저에서 전체 화면을 허용해 주세요.')
    }
  }
  function changeView(next: ViewChange) {
    update({
      ...state,
      count: next.count ?? state.count,
      offset: next.offset ?? state.offset,
      display: next.display ? { ...state.display, ...next.display } : state.display,
    })
  }
  const controls = {
    state,
    update,
    changeView,
    show,
    toggleFull,
    full,
    snapshot: () => image.current?.(),
  }
  function jump(time: number) {
    changeView({ ...atDate(bars, view.count, time), display: autoPrice })
  }
  function closeSheet() {
    show(null)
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

  const last = bars[bars.length - view.offset - 1]
  return (
    <div className="chart-panel" ref={container}>
      {failure && (
        <button role="alert" onClick={() => setFailure('')}>
          {failure}
        </button>
      )}
      {sheet === 'display' && (
        <ChartSettings
          value={state.display}
          save={(display) => changeView({ display })}
          close={closeSheet}
        />
      )}
      {sheet === 'date' && (
        <JumpDate bars={bars} time={last?.time ?? 0} jump={jump} close={closeSheet} />
      )}
      {sheet === 'saved' && (
        <SavedCharts
          chart={state}
          load={(s) => {
            update(s)
            setHistory([])
            cancel()
            focusLane('')
          }}
          close={closeSheet}
        />
      )}
      {context && (
        <ContextMenu target={context} controls={controls} close={() => menu(null)}>
          <button
            className="menu-item"
            onClick={() => {
              jump(context.point.time)
              menu(null)
            }}
          >
            <Icon name="calendar" />이 날짜를 중앙에
          </button>
          <button
            className="menu-item"
            onClick={() => {
              draw({
                kind: 'horizontal',
                code: stock.code,
                interval,
                color,
                start: context.point,
                end: context.point,
              })
              setHidden(false)
              menu(null)
            }}
          >
            <Icon name="horizontal" />이 가격에 수평선
          </button>
        </ContextMenu>
      )}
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
      <ChartHeader
        controls={controls}
        changeStudies={changeStudies}
        ask={() =>
          open({
            kind: 'chat',
            stock,
            draft: '',
            questions: [{ stock, text: stock.name + '의 최근 주가 흐름을 요약해 줘.' }],
          })
        }
      />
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
          image={image}
          menu={menu}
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
      <ChartFooter
        controls={controls}
        bars={bars}
        help={tool !== 'cursor' ? tools[tool] + ' · 차트 위를 드래그하세요' : ''}
      />
    </div>
  )
}
