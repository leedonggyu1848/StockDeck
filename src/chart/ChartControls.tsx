import { LivePrice } from '../market/LivePrice.tsx'
import { MinutePeriod } from './MinutePeriod.tsx'
import { hasToss } from '../market/data.ts'
import { live } from '../market/mode.ts'
import { useId, useRef, type ReactNode } from 'react'
import { day, number, won } from '../market/format.ts'
import { intervals as allIntervals, isIntraday, usesToss, type Bar } from '../market/series.ts'
import { Icon, IconButton } from '../ui/Icon.tsx'
import { StockSearch } from '../ui/StockSearch.tsx'
import { Floating, Popover } from '../ui/Popover.tsx'
import type { ChartState, Point, Study } from './model.ts'
import { autoPrice, chartTypes, scales } from './options.ts'
import { Studies } from './Studies.tsx'
import { viewport, zoom, type Location } from './geometry.ts'
import { resetView, type ViewChange } from './navigation.ts'
import './controls.css'

const dailyIntervals = allIntervals.filter((i) => !isIntraday(i))

export type ChartSheet = 'display' | 'date' | 'saved' | 'compare' | 'rules'
export type Controls = {
  state: ChartState
  update: (s: ChartState) => void
  changeView: (patch: ViewChange) => void
  show: (sheet: ChartSheet) => void
  toggleFull: () => void
  full: boolean
  snapshot: () => void
  events: () => void
  backtest: () => void
  selectVwap: () => void
}

function ChartTypes({
  state,
  changeView,
  close,
}: Pick<Controls, 'state' | 'changeView'> & { close: () => void }) {
  return (
    <>
      <div className="menu-label">차트 유형</div>
      {chartTypes.map((type) => (
        <button
          key={type}
          className="menu-item"
          aria-pressed={type === state.display.type}
          onClick={() => {
            changeView({ display: { type, ...autoPrice } })
            close()
          }}
        >
          {type}
          {state.display.type === type && <Icon name="check" />}
        </button>
      ))}
      <hr />
      {live && hasToss && (
        <>
          <div className="menu-label">원주가 보기 · 해제하면 수정주가</div>
          {(isIntraday(state.interval) ? [true] : [false, true]).map((unified) => {
            const active =
              !state.display.adjusted && usesToss(state.interval, state.display) === unified
            return (
              <button
                key={String(unified)}
                className="menu-item"
                aria-pressed={active}
                onClick={() => {
                  const price = active
                    ? { adjusted: true, unified: undefined }
                    : { adjusted: false, unified }
                  changeView({ offset: 0, display: { ...price, ...autoPrice } })
                  close()
                }}
              >
                {unified ? '토스 통합 원주가' : 'KRX 원주가'}
                {active && <Icon name="check" size={13} />}
              </button>
            )
          })}
        </>
      )}
      {live && !hasToss && <div className="menu-label">KRX 원주가 · 일봉 기준</div>}
      {!live && (
        <button
          className="menu-item"
          role="checkbox"
          aria-checked={state.display.adjusted}
          onClick={() =>
            changeView({ offset: 0, display: { adjusted: !state.display.adjusted, ...autoPrice } })
          }
        >
          <span className="tick">{state.display.adjusted && <Icon name="check" size={13} />}</span>
          수정주가
        </button>
      )}
    </>
  )
}

export function ChartHeader({
  controls,
  changeStudies,
  ask,
}: {
  controls: Controls
  changeStudies: (v: readonly Study[]) => void
  ask: () => void
}) {
  const { state, update, show, toggleFull, full, snapshot, changeView } = controls
  const { stock, interval, studies } = state
  const intervals = live && !hasToss ? dailyIntervals : allIntervals
  const selectInterval = (i: typeof interval) =>
    update({ ...state, interval: i, offset: 0, display: { ...state.display, ...autoPrice } })
  return (
    <div className="chart-tools row">
      <StockSearch
        label="차트 종목 검색"
        stock={stock}
        onSelect={(stock) =>
          update({ ...state, stock, offset: 0, display: { ...state.display, ...autoPrice } })
        }
      />
      <div className="timeframes row">
        {intervals.map((i) => (
          <button
            key={i}
            title={i + '봉'}
            aria-pressed={i === interval}
            onClick={() => selectInterval(i)}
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
          if (choice) selectInterval(choice)
        }}
      >
        {intervals.map((i) => (
          <option key={i} value={i}>
            {i}봉
          </option>
        ))}
      </select>
      {live && isIntraday(interval) && (
        <MinutePeriod
          period={state.minutePeriod}
          select={(minutePeriod) =>
            update({
              ...state,
              minutePeriod,
              offset: 0,
              display: { ...state.display, ...autoPrice },
            })
          }
        />
      )}
      <span className="divider" />
      <Popover
        label="차트 유형"
        className="icon-btn chart-type"
        trigger={
          <Icon
            name={state.display.type === '선' || state.display.type === '영역' ? 'trend' : 'chart'}
            size={18}
          />
        }
      >
        {(close) => <ChartTypes {...{ state, changeView, close }} />}
      </Popover>
      <Studies studies={studies} change={changeStudies} selectVwap={controls.selectVwap} />
      <IconButton
        icon="compare"
        label="종목 비교"
        aria-pressed={state.compare.codes.length > 0}
        className="quick-compare"
        onClick={() => show('compare')}
      />
      <span className="push" />
      <button
        className="quick-test"
        aria-label="현재 구간 백테스트"
        title="현재 구간 백테스트"
        onClick={controls.backtest}
      >
        <Icon name="flask" size={16} />
        <span>백테스트</span>
      </button>
      <button className="ask-chart" aria-label="AI 채팅 열기" title="AI 채팅 열기" onClick={ask}>
        <Icon name="chat" />
        AI 채팅
      </button>
      <IconButton
        icon="sliders"
        label="차트 설정"
        className="quick-display"
        onClick={() => show('display')}
      />
      <IconButton
        icon={full ? 'restore' : 'maximize'}
        label={full ? '전체 화면 종료' : '차트 전체 화면'}
        className="quick-full"
        onClick={toggleFull}
      />
      <Popover
        label="차트 메뉴"
        trigger={<Icon name="more" size={18} />}
        align="right"
        popupClass="chart-menu"
      >
        {(close) => {
          const action = (fn: () => void) => () => {
            close()
            fn()
          }
          return (
            <>
              <div className="menu-label">차트</div>
              <button className="menu-item" onClick={action(controls.backtest)}>
                <Icon name="flask" />
                구간 백테스트
              </button>
              <button className="menu-item" onClick={action(() => show('display'))}>
                <Icon name="sliders" />
                차트 설정
              </button>
              <button className="menu-item" onClick={action(() => show('date'))}>
                <Icon name="calendar" />
                날짜로 이동
              </button>
              <button className="menu-item" onClick={action(() => show('compare'))}>
                <Icon name="compare" />
                종목 · 지수 비교
              </button>
              <button className="menu-item" onClick={action(() => show('rules'))}>
                <Icon name="indicator" />
                조건 강조{state.rules.length ? ' · ' + state.rules.length : ''}
              </button>
              <button className="menu-item" onClick={action(controls.events)}>
                <Icon name="book" />
                이벤트 · 노트
              </button>
              <button className="menu-item" onClick={action(() => show('saved'))}>
                <Icon name="save" />
                차트 저장 · 불러오기
              </button>
              <button className="menu-item" onClick={action(snapshot)}>
                <Icon name="camera" />
                PNG로 저장
              </button>
              <button className="menu-item" onClick={action(toggleFull)}>
                <Icon name="maximize" />
                {full ? '전체 화면 종료' : '차트 전체 화면'}
              </button>
              <hr />
              <ChartTypes {...{ state, changeView, close }} />
            </>
          )
        }}
      </Popover>
    </div>
  )
}

export function ChartFooter({
  controls,
  bars,
  help,
}: {
  controls: Controls
  bars: readonly Bar[]
  help: string
}) {
  const { state, changeView, show } = controls
  const view = viewport(state, bars.length)
  const first = bars[bars.length - view.offset - view.count],
    last = bars[bars.length - view.offset - 1]
  const all = view.count === bars.length
  const showRange = (count: number) =>
    changeView({ ...viewport({ count, offset: 0 }, bars.length), display: autoPrice })
  return (
    <div className="chart-footer row">
      {[30, 60, 120, 240].map((n) => (
        <button
          key={n}
          className="quick-range"
          aria-pressed={n === view.count && !all}
          disabled={n > bars.length}
          onClick={() => showRange(n)}
        >
          {n}봉
        </button>
      ))}
      <button
        aria-label="전체 기간 보기"
        title={'전체 기간 보기 · ' + number(bars.length) + '봉'}
        aria-pressed={all}
        onClick={() => showRange(bars.length)}
      >
        전체
      </button>
      <span className="divider" />
      <IconButton
        icon="minus"
        label="차트 축소"
        disabled={all}
        onClick={() => changeView(zoom(view, bars.length, 1.3, 0.5))}
      />
      <IconButton
        icon="plus"
        label="차트 확대"
        onClick={() => changeView(zoom(view, bars.length, 0.75, 0.5))}
      />
      <IconButton icon="reset" label="최신 봉으로 초기화" onClick={() => changeView(resetView)} />
      <IconButton icon="calendar" label="날짜로 이동" onClick={() => show('date')} />
      {hasToss && state.stock.quote && !state.stock.archived && (
        <LivePrice code={state.stock.code} />
      )}
      <small className="push chart-range">
        {help ? help + ' · Esc로 종료' : first && last && day(first.time) + ' – ' + day(last.time)}
      </small>
      <Popover
        label="가격 축 표시"
        className="scale-button"
        align="right"
        trigger={
          <>
            {state.compare.codes.some((c) => c !== state.stock.code)
              ? '백분율'
              : state.display.scale}
            <Icon name="chevron" size={12} />
          </>
        }
      >
        {(close) => (
          <>
            {scales.map((scale) => (
              <button
                key={scale}
                className="menu-item"
                aria-pressed={state.display.scale === scale}
                onClick={() => {
                  changeView({ display: { scale, ...autoPrice } })
                  close()
                }}
              >
                {scale}
              </button>
            ))}
            <hr />
            <button
              className="menu-item"
              onClick={() => {
                changeView({ display: autoPrice })
                close()
              }}
            >
              가격 축 자동 맞춤
            </button>
          </>
        )}
      </Popover>
    </div>
  )
}

export type ChartTarget = Location & { point: Point; index: number }
export function ContextMenu({
  target,
  close,
  controls,
  children,
}: {
  target: ChartTarget
  close: () => void
  controls: Controls
  children: ReactNode
}) {
  const id = useId()
  const anchor = useRef<HTMLSpanElement>(null)
  return (
    <>
      <span style={{ position: 'fixed', left: target.x, top: target.y }} ref={anchor} />
      <Floating anchor={anchor} id={id} className="chart-menu" close={close} focus>
        <div className="menu-label">
          {day(target.point.time)} · {won(target.point.price)}
        </div>
        {children}
        <hr />
        <button
          className="menu-item"
          onClick={() => {
            controls.changeView(resetView)
            close()
          }}
        >
          <Icon name="reset" />
          차트 초기화
        </button>
        <button
          className="menu-item"
          onClick={() => {
            controls.snapshot()
            close()
          }}
        >
          <Icon name="camera" />
          PNG로 저장
        </button>
        <button
          className="menu-item"
          onClick={() => {
            controls.show('display')
            close()
          }}
        >
          <Icon name="sliders" />
          차트 설정
        </button>
      </Floating>
    </>
  )
}
