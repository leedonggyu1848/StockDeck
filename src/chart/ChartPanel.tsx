import { definition } from './studies/registry.ts'
import { priceSource, resources, sourceLabel } from '../market/data.ts'
import { isIntraday, usesToss } from '../market/series.ts'
import { MinutePeriod } from './MinutePeriod.tsx'
import { useResource, useStock, type StockData } from '../market/useData.ts'
import { StockSearch } from '../ui/StockSearch.tsx'
import type { Color } from '../workspace/links.ts'
import { RuleDialog } from './analysis/RuleDialog.tsx'
import { CompareDialog, useComparisons } from './analysis/CompareDialog.tsx'
import { findListing } from '../market/catalog.ts'
import { useEvents } from './events/useEvents.tsx'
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

import { Icon } from '../ui/Icon.tsx'

import { useDrawings } from './drawings/useDrawings.ts'
import { DrawingToolbar } from './drawings/DrawingToolbar.tsx'
import { toolHelp } from './drawings/model.ts'
import type { ViewProps } from '../workspace/commands.tsx'
import type { Theme } from '../workspace/state.ts'
import { ChartPlot } from './ChartPlot.tsx'
import { viewport, atDate, indexForTime } from './geometry.ts'
import type { ChartState } from './model.ts'

import { RangeDialog } from './analysis/RangeDialog.tsx'
import './chart.css'

type Props = ViewProps<ChartState> & { theme: Theme; crosshair?: Color }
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
  const tossSeries = !!stock.quote && usesToss(interval, display)
  function changePeriod(selected?: typeof minutePeriod) {
    props.update({ ...props.state, minutePeriod: selected, offset: 0 })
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
        <button role="alert" onClick={() => setFailure('')}>
          {failure}
        </button>
      )}

      {candles.error && !!candles.data?.get(interval)?.length && (
        <button role="alert" onClick={candles.retry}>
          {candles.error} · 다시 시도
        </button>
      )}
      {stock.quote && !candles.data?.get(interval)?.length ? (
        <div className="chart-panel">
          <div className="chart-tools row">
            <StockSearch
              label="차트 종목 검색"
              stock={stock}
              onSelect={(next) =>
                props.update({
                  ...props.state,
                  stock: next,
                  offset: 0,
                  display: { ...props.state.display, ...autoPrice },
                })
              }
            />
            {isIntraday(interval) && <MinutePeriod period={minutePeriod} select={changePeriod} />}
            {tossSeries && (
              <button
                onClick={() =>
                  props.update({
                    ...props.state,
                    interval: '일',
                    offset: 0,
                    display: { ...display, adjusted: false, unified: false, ...autoPrice },
                  })
                }
              >
                KRX 일봉으로
              </button>
            )}
          </div>
          <p className="empty-message" role="status">
            {candles.error ? (
              <>
                {candles.error} <button onClick={candles.retry}>다시 시도</button>
              </>
            ) : candles.data && !candles.loading ? (
              <>
                저장된 기간에 거래가 있는 봉이 없어요.{' '}
                <button onClick={candles.retry}>다시 시도</button>
              </>
            ) : (
              sourceLabel(interval, display) + ' 불러오는 중… ' + (candles.progress ?? '')
            )}
          </p>
        </div>
      ) : (
        <ChartContent
          key={[
            stock.code,
            interval,
            display.adjusted,
            usesToss(interval, display),
            minutePeriod?.oldest,
            minutePeriod?.latest,
          ].join('.')}
          {...props}
          data={data}
          full={full}
          toggleFull={toggleFull}
        />
      )}
    </div>
  )
}

function ChartContent({
  state,
  data,
  update,
  open,
  theme,
  crosshair,
  full,
  toggleFull,
}: Props & { data: StockData; full: boolean; toggleFull: () => void }) {
  const { stock, interval, studies } = state
  const raw = marketBars(stock, interval, state.display, state.minutePeriod)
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
  const d = useDrawings(state, bars, update)
  const [range, setRange] = useState<[number, number] | null>(null)
  const [testFirst, preferTest] = useState(false)
  function analyze(a: number, b: number, test = false) {
    preferTest(test)
    setRange([Math.min(a, b), Math.max(a, b)])
  }
  const image = useRef<() => void>(null)
  const [pan, setPan] = useState<{ count: number; futureBars: number } | null>(null)
  const [sheet, show] = useState<ChartSheet | null>(null)
  const [context, menu] = useState<ChartTarget | null>(null)
  function changeView(next: ViewChange) {
    if (
      next.count !== undefined ||
      next.offset !== undefined ||
      next.display?.padding !== undefined
    )
      setPan(
        next.futureBars && next.count ? { count: next.count, futureBars: next.futureBars } : null,
      )
    update({
      ...state,
      count: next.count ?? state.count,
      offset: next.offset ?? state.offset,
      display: next.display ? { ...state.display, ...next.display } : state.display,
    })
  }
  const comparison = useComparisons(state, bars)
  const events = useEvents(state, raw, data, update, jump)
  const controls = {
    selectVwap: () => {
      if (focus !== 'price') focusLane('')
      d.choose('avwap')
    },
    events: () => events.show('filter'),
    backtest: () =>
      analyze(bars.length - view.offset - view.count, bars.length - view.offset - 1, true),
    state,
    update,
    changeView,
    show,
    toggleFull,
    full,
    snapshot: () => image.current?.(),
  }
  function jump(time: number) {
    const i = indexForTime(bars, time, interval)
    changeView({
      ...atDate(bars, view.count, i === null ? time : (bars[i]?.time ?? time)),
      display: autoPrice,
    })
  }
  function closeSheet() {
    show(null)
  }
  const last = bars[bars.length - view.offset - 1]
  return (
    <div className="chart-panel" onKeyDown={d.onKeyDown}>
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
          testFirst={testFirst}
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
            open({
              ...state,
              ...window,
              stock: result,
              display: { ...state.display, ...autoPrice },
            })
          }}
          events={events.items}
          data={data}
          note={events.create}
          mark={events.mark}
          chart={state}
          bars={raw}
          range={range}
          close={() => setRange(null)}
        />
      )}
      {sheet === 'display' && (
        <ChartSettings
          chart={state}
          save={(display) => {
            const changed = sourceLabel(interval, display) !== sourceLabel(interval, state.display)
            changeView(changed ? { display: { ...display, ...autoPrice }, offset: 0 } : { display })
          }}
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
            focusLane('')
          }}
          close={closeSheet}
        />
      )}
      {context && (
        <ContextMenu target={context} controls={controls} close={() => menu(null)}>
          <button
            disabled={context.index >= bars.length - view.offset}
            className="menu-item"
            onClick={() => {
              d.addVwap(context.index)
              menu(null)
            }}
          >
            <Icon name="avwap" />
            여기서 Anchored VWAP 시작
          </button>
          <button
            disabled={context.index >= bars.length}
            className="menu-item"
            onClick={() => {
              events.create(context.point.time)
              menu(null)
            }}
          >
            <Icon name="book" />
            리서치 노트 추가
          </button>
          <button
            className="menu-item"
            onClick={() => {
              analyze(bars.length - view.count - view.offset, bars.length - 1 - view.offset)
              menu(null)
            }}
          >
            <Icon name="range" />
            보이는 구간 분석
          </button>
          <button
            disabled={context.index >= bars.length - view.offset}
            className="menu-item"
            onClick={() => {
              analyze(context.index, bars.length - 1 - view.offset)
              menu(null)
            }}
          >
            <Icon name="flask" />
            여기부터 마지막 봉까지 분석
          </button>
          <button
            disabled={context.index >= bars.length}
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
              d.save(d.create('horizontal', context.point))
              menu(null)
            }}
          >
            <Icon name="horizontal" />이 가격에 수평선
          </button>
          <button
            className="menu-item"
            onClick={() => {
              d.save(d.create('vertical', context.point))
              menu(null)
            }}
          >
            <Icon name="time" />이 날짜에 수직선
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
            draft: stock.name + '의 최근 주가 흐름을 요약해 줘.',
            questions: [],
          })
        }
      />
      <div className="chart-body">
        <DrawingToolbar d={d} />
        <div className="chart-scroll">
          <ChartPlot
            futureBars={pan?.count === view.count ? pan.futureBars : 0}
            crosshair={crosshair}
            comparison={comparison}
            events={events.visible}
            showEvents={events.show}
            image={image}
            menu={menu}
            actions={{ studies, change: changeStudies, edit, focus: focusLane }}
            {...{ focus, state, bars, theme, d, analyze, changeView }}
          />
        </div>
      </div>
      <ChartFooter controls={controls} bars={bars} help={toolHelp(d.tool)} />
    </div>
  )
}
