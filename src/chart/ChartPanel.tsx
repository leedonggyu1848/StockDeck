import { changeSeries, displayChange } from './transitions.ts'
import { basisMarkers } from './basisMarkers.ts'
import { definition } from './studies/registry.ts'
import { priceSource, resources, sourceLabel } from '../market/data.ts'
import { isIntraday, usesToss, resolvePriceBasis } from '../market/series.ts'
import { MinutePeriod } from './MinutePeriod.tsx'
import { useResource, useStock, type StockData } from '../market/useData.ts'
import { dateTime } from '../market/format.ts'
import type { CandleStatus } from '../market/LivePrice.tsx'
import { Button, MenuItem, Dialog, Icon, IconButton, StockToolbar } from '@/ui'
import type { Color } from '../workspace/links.ts'
import { RuleDialog } from './analysis/RuleDialog.tsx'
import { CompareDialog, useComparisons } from './analysis/CompareDialog.tsx'
import { findListing } from '../market/catalog.ts'
import { useEvents } from './events/useEvents.tsx'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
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
import { StudyForm } from './studies/StudyForm.tsx'
import type { Study, ChartState, RangeMarker } from './model.ts'

import { useDrawings } from './drawings/useDrawings.ts'
import { DrawingToolbar } from './drawings/DrawingToolbar.tsx'
import { toolHelp } from './drawings/model.ts'
import type { ViewProps } from '../workspace/commands.tsx'
import type { Theme } from '../workspace/state.ts'
import { PricePreview } from './PricePreview.tsx'
import { ChartPlot } from './ChartPlot.tsx'
import { hasComparison, viewport, atDate, indexForTime } from './geometry.ts'

import { RangeDialog } from './analysis/RangeDialog.tsx'
import './chart.css'

type Props = ViewProps<ChartState> & { theme: Theme; crosshair?: Color }
type Selection = { range: [number, number]; testFirst: boolean; basisDay?: number }
function selection(a: number, b: number, target?: '백테스트' | number): Selection {
  return {
    range: [Math.min(a, b), Math.max(a, b)],
    testFirst: target === '백테스트',
    basisDay: typeof target === 'number' ? target : undefined,
  }
}
export function ChartPanel(props: Props) {
  const { stock, interval } = props.state
  const visible = props.state.events.visible
  const data = useStock(
    stock.code,
    false,
    visible.some((k) => ['공시', '배당', '분할'].includes(k)),
    visible.includes('실적') ||
      props.state.studies.some((s) => !s.hidden && definition(s.key).category === '재무'),
  )
  const { display, minutePeriod } = props.state
  const source = stock.quote
    ? priceSource(stock.code, interval, display, minutePeriod)
    : resources(stock.code).candles
  const candles = useResource(source, !!stock.quote)
  const preview = candles.preview?.get(interval)
  const tossSeries = !!stock.quote && usesToss(interval, display)
  function changePeriod(selected?: typeof minutePeriod) {
    props.update(changeSeries(props.state, { minutePeriod: selected }))
  }
  const container = useRef<HTMLDivElement>(null)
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
  return (
    <div className="chart-surface" ref={container}>
      {failure && (
        <div role="alert">
          <Button onClick={() => setFailure('')}>{failure}</Button>
        </div>
      )}

      {candles.error && !!candles.data?.get(interval)?.length && (
        <div role="alert">
          <Button onClick={candles.retry}>{candles.error} · 다시 시도</Button>
        </div>
      )}
      {stock.quote && !candles.data?.get(interval)?.length ? (
        <div className="chart-panel">
          <StockToolbar
            className="chart-tools"
            label="차트 종목 검색"
            stock={stock}
            onSelect={(next) => props.update(changeSeries(props.state, { stock: next }))}
          >
            {isIntraday(interval) && <MinutePeriod period={minutePeriod} select={changePeriod} />}
            {tossSeries && (candles.error || (candles.data && !candles.loading)) && (
              <Button
                onClick={() =>
                  props.update(changeSeries(props.state, { interval: '일', basis: 'krx-raw' }))
                }
              >
                KRX 일봉으로
              </Button>
            )}
          </StockToolbar>
          {preview?.length &&
          preview.length > props.state.offset &&
          (!props.state.offset || props.state.offset + props.state.count <= preview.length) ? (
            <PricePreview bars={preview} state={props.state} theme={props.theme} />
          ) : (
            <p className="empty-message" role="status">
              {candles.error ? (
                <>
                  {candles.error} <Button onClick={candles.retry}>다시 시도</Button>
                </>
              ) : candles.data && !candles.loading ? (
                <>
                  저장된 기간에 거래가 있는 봉이 없어요.{' '}
                  <Button onClick={candles.retry}>다시 시도</Button>
                </>
              ) : (
                sourceLabel(interval, display, stock) + ' 불러오는 중… ' + (candles.progress ?? '')
              )}
            </p>
          )}
        </div>
      ) : (
        <ChartContent
          key={[
            stock.code,
            interval,
            resolvePriceBasis(interval, display),
            minutePeriod?.oldest,
            minutePeriod?.latest,
          ].join('.')}
          {...props}
          data={data}
          candleStatus={candles}
          full={full}
          toggleFull={() => void toggleFull()}
        />
      )}
    </div>
  )
}

function TargetCaption({
  state: { target, interval },
  barTime,
  jump,
  clear,
}: {
  state: ChartState
  barTime?: number
  jump: (time: number) => void
  clear: () => void
}) {
  if (!target || (barTime == null && target.kind !== '시장 기준일')) return null
  return (
    <div className="row target-caption">
      <Button size="sm" title="이 날짜를 다시 가운데로 이동" onClick={() => jump(target.time)}>
        {target.kind} {dateTime(target.time, interval)}
        {barTime == null && ' · 유효한 일봉 없음'}
        {barTime != null &&
          target.kind === '공시 접수' &&
          target.time !== barTime &&
          ' → ' + dateTime(barTime, interval) + ' 거래일'}
      </Button>
      <IconButton size={14} label="날짜 강조 해제" icon="close" onClick={clear} />
    </div>
  )
}

function ChartContent({
  state,
  data,
  candleStatus,
  update,
  open,
  theme,
  crosshair,
  full,
  toggleFull,
}: Props & { data: StockData; candleStatus: CandleStatus; full: boolean; toggleFull: () => void }) {
  const { stock, interval, studies } = state
  const raw = marketBars(stock, interval, state.display, state.minutePeriod)
  const bars = useMemo(
    () => (state.display.type === '하이킨 아시' ? heikinAshi(raw) : raw),
    [raw, state.display.type],
  )
  const [editor, setEditor] = useState<Study | null>(null)
  const [focus, setFocus] = useState('')
  function changeStudies(next: readonly Study[]) {
    if (focus && !next.some((s) => s.lane === focus && !s.hidden)) setFocus('')
    update({ ...state, studies: next })
  }
  const view = viewport(state, bars.length)
  const daily =
    stock.quote && !usesToss(interval, state.display) ? data.candles.data?.get('일') : undefined
  const basisMarks = useMemo(
    () => basisMarkers(daily, raw, interval, { count: view.count, offset: view.offset }),
    [daily, raw, interval, view.count, view.offset],
  )
  const d = useDrawings(state, bars, update)
  const [range, setRange] = useState<Selection | null>(null)
  const analyze = (a: number, b: number) => setRange(selection(a, b))
  const image = useRef<() => void>(null)
  const [sheet, setSheet] = useState<ChartSheet | null>(null)
  const [context, setContext] = useState<ChartTarget | null>(null)
  function changeView(next: ViewChange, target = state.target) {
    const display = next.display ? { ...state.display, ...next.display } : state.display
    update({
      ...state,
      count: next.count ?? state.count,
      offset: next.offset ?? state.offset,
      display,
      target:
        resolvePriceBasis(interval, display) === resolvePriceBasis(interval, state.display)
          ? target
          : undefined,
    })
  }
  const comparison = useComparisons(state, bars)
  const events = useEvents(state, raw, data, update, jump)
  const end = bars.length - view.offset
  const analyzeVisible = (target?: '백테스트' | number) =>
    setRange(selection(end - view.count, end - 1, target))
  const controls = {
    comparing: hasComparison(comparison.lines),
    selectVwap: () => {
      if (focus !== 'price') setFocus('')
      d.choose('avwap')
    },
    events: () => events.show('filter'),
    summary: () => analyzeVisible(basisMarks.at(-1)?.time),
    backtest: () => analyzeVisible('백테스트'),
    state,
    update,
    changeView,
    show: setSheet,
    toggleFull,
    full,
    snapshot: () => image.current?.(),
  }
  function jump(time: number, kind?: RangeMarker) {
    const i = indexForTime(bars, time, interval)
    changeView(
      {
        ...atDate(bars, view.count, i === null ? time : (bars[i]?.time ?? time)),
        display: autoPrice,
      },
      kind ? { kind, time } : undefined,
    )
  }
  function closeSheet() {
    setSheet(null)
  }
  const last = bars[bars.length - view.offset - 1]
  const target = state.target
  // 새 창의 일봉을 받은 뒤 한 번만 이동한다. 이후에는 사용자의 스크롤을 유지한다.
  useLayoutEffect(() => {
    if (!target?.pending) return
    update({
      ...state,
      ...atDate(bars, view.count, target.time),
      target: { kind: target.kind, time: target.time },
    })
  }, [target, state, bars, view.count, update])
  const index = target ? indexForTime(bars, target.time, interval) : null
  const targetIndex =
    target?.kind === '시장 기준일' && index !== null && bars[index]?.time !== target.time
      ? null
      : index
  const targetBar = targetIndex !== null ? bars[targetIndex] : null
  return (
    // 자식 캔버스와 도형 도구가 보낸 단축키를 한 곳에서 처리한다.
    // oxlint-disable-next-line jsx-a11y/no-noninteractive-element-interactions
    <div className="chart-panel" role="group" aria-label="차트" onKeyDown={d.onKeyDown}>
      {events.dialogs}
      {sheet === 'rules' && (
        <RuleDialog
          chart={state}
          bars={bars}
          save={(rules) => update({ ...state, rules })}
          close={closeSheet}
        />
      )}
      {sheet === 'compare' && (
        <CompareDialog
          chart={state}
          bars={bars}
          value={comparison}
          change={(compare) => update({ ...state, compare })}
          close={closeSheet}
        />
      )}
      {range && (
        <RangeDialog
          highlight={jump}
          {...range}
          locate={(match) => {
            const result = findListing(match.code)
            if (!result) return
            const total =
              match.total ?? marketBars(result, interval, state.display, state.minutePeriod).length
            const window = viewport(
              { count: match.to - match.from + 1, offset: total - match.to - 1 },
              total,
            )
            setRange(null)
            open({ ...changeSeries(state, { stock: result }), ...window })
          }}
          events={events.items}
          data={data}
          note={events.create}
          mark={events.mark}
          chart={state}
          bars={raw}
          close={() => setRange(null)}
        />
      )}
      {sheet === 'display' && (
        <ChartSettings
          chart={state}
          comparing={controls.comparing}
          save={(display) => changeView(displayChange(state, display))}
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
            d.cancel()
            setFocus('')
          }}
          close={closeSheet}
        />
      )}
      {context && (
        <ContextMenu target={context} controls={controls} close={() => setContext(null)}>
          <MenuItem
            disabled={context.index >= bars.length - view.offset}

            onClick={() => {
              d.addVwap(context.index)
              setContext(null)
            }}
          >
            <Icon name="avwap" />
            여기서 Anchored VWAP 시작
          </MenuItem>
          <MenuItem
            disabled={context.index >= bars.length}

            onClick={() => {
              events.create(context.point.time)
              setContext(null)
            }}
          >
            <Icon name="book" />
            리서치 노트 추가
          </MenuItem>
          <MenuItem
            onClick={() => {
              controls.summary()
              setContext(null)
            }}
          >
            <Icon name="range" />
            보이는 구간 분석
          </MenuItem>
          <MenuItem
            disabled={context.index >= bars.length - view.offset}

            onClick={() => {
              analyze(context.index, bars.length - 1 - view.offset)
              setContext(null)
            }}
          >
            <Icon name="flask" />
            여기부터 마지막 봉까지 분석
          </MenuItem>
          <MenuItem
            disabled={context.index >= bars.length}

            onClick={() => {
              jump(context.point.time)
              setContext(null)
            }}
          >
            <Icon name="calendar" />이 날짜를 중앙에
          </MenuItem>
          <MenuItem
            onClick={() => {
              d.save(d.create('horizontal', context.point))
              setContext(null)
            }}
          >
            <Icon name="horizontal" />이 가격에 수평선
          </MenuItem>
          <MenuItem
            onClick={() => {
              d.save(d.create('vertical', context.point))
              setContext(null)
            }}
          >
            <Icon name="time" />이 날짜에 수직선
          </MenuItem>
        </ContextMenu>
      )}
      {editor && (
        <Dialog title="보조지표 편집" close={() => setEditor(null)}>
          <StudyForm
            value={editor}
            cancel={() => setEditor(null)}
            save={(s) => {
              changeStudies(studies.map((v) => (v.id === s.id ? s : v)))
              setEditor(null)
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
            draft: stock.name + '의 최근 주가 흐름을 요약해 줘.',
            questions: [],
          })
        }
      />
      <TargetCaption
        state={state}
        barTime={targetBar?.time}
        jump={jump}
        clear={() => update({ ...state, target: undefined })}
      />
      <div className="chart-body">
        <DrawingToolbar d={d} />
        <div className="chart-scroll">
          <ChartPlot
            inspect={analyzeVisible}
            basisMarks={basisMarks}
            targetIndex={targetIndex}
            crosshair={crosshair}
            comparison={comparison}
            events={events.visible}
            showEvents={events.show}
            image={image}
            menu={setContext}
            actions={{ studies, change: changeStudies, edit: setEditor, focus: setFocus }}
            {...{ focus, state, bars, raw, theme, d, analyze, changeView }}
          />
        </div>
      </div>
      <ChartFooter
        basisMarks={basisMarks}
        controls={controls}
        bars={bars}
        candleStatus={candleStatus}
        help={toolHelp(d.tool)}
      />
    </div>
  )
}
