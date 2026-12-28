import { StockStar } from '../market/Watchlist.tsx'
import type { BasisMark } from './basisMarkers.ts'
import { changeSeries, displayChange } from './transitions.ts'
import { LivePrice, type CandleStatus } from '../market/LivePrice.tsx'
import { MinutePeriod } from './MinutePeriod.tsx'
import { hasToss, today } from '../market/data.ts'
import { live } from '../market/mode.ts'
import { useId, useRef, type ReactNode } from 'react'
import { dateTime, day, number, won } from '../market/format.ts'
import {
  barEnd,
  intervals as allIntervals,
  isIntraday,
  resolvePriceBasis,
  type PriceBasis,
  usesToss,
  type Bar,
} from '../market/series.ts'
import {
  Button,
  IconButton,
  CheckItem,
  MenuItem,
  Icon,
  Floating,
  Popover,
  StockToolbar,
  Timeframes,
} from '@/ui'
import type { ChartState, Point, Study } from './model.ts'
import {
  priceOptions,
  selectPricing,
  autoPrice,
  chartTypes,
  scales,
  comparisonScaleNote,
} from './options.ts'
import { Studies } from './Studies.tsx'
import { viewport, zoom, type Location } from './geometry.ts'
import { resetView, type ViewChange } from './navigation.ts'
import './controls.css'

const dailyIntervals = allIntervals.filter((i) => !isIntraday(i))

export type ChartSheet = 'display' | 'date' | 'saved' | 'compare' | 'rules'
export type Controls = {
  comparing: boolean
  state: ChartState
  update: (s: ChartState) => void
  changeView: (patch: ViewChange) => void
  show: (sheet: ChartSheet) => void
  toggleFull: () => void
  full: boolean
  snapshot: () => void
  events: () => void
  summary: () => void
  backtest: () => void
  selectVwap: () => void
}

function ChartTypes({
  state,
  changeView,
  close,
}: Pick<Controls, 'state' | 'changeView'> & { close: () => void }) {
  const current = resolvePriceBasis(state.interval, state.display)
  function choice(basis: PriceBasis, label: string) {
    const active = current === basis
    return (
      <MenuItem
        key={basis}
        aria-pressed={active}
        onClick={() => {
          changeView(displayChange(state, selectPricing(state.display, basis)))
          close()
        }}
      >
        {label}
        {active && <Icon name="check" size={13} />}
      </MenuItem>
    )
  }
  return (
    <>
      <div className="menu-label">차트 유형</div>
      {chartTypes.map((type) => (
        <MenuItem
          key={type}

          aria-pressed={type === state.display.type}
          onClick={() => {
            changeView({ display: { type, ...autoPrice } })
            close()
          }}
        >
          {type}
          {state.display.type === type && <Icon name="check" />}
        </MenuItem>
      ))}
      <hr />
      {live && hasToss && (
        <>
          <div className="menu-label">토스 통합 시세</div>
          {priceOptions.map(({ basis, label }) => choice(basis, label))}
          {!isIntraday(state.interval) && (
            <>
              <div className="menu-label">공공데이터포털 · 원주가</div>
              {choice('krx-raw', 'KRX 일봉 기준')}
            </>
          )}
        </>
      )}
      {live && !hasToss && <div className="menu-label">KRX 원주가 · 일봉 기준</div>}
      {!live && (
        <CheckItem
          menu

          checked={state.display.adjusted}
          onClick={() =>
            changeView(
              displayChange(state, { ...state.display, adjusted: !state.display.adjusted }),
            )
          }
        >
          수정주가
        </CheckItem>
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
  const selectInterval = (i: typeof interval) => update(changeSeries(state, { interval: i }))
  return (
    <StockToolbar
      className="chart-tools"
      label="차트 종목 검색"
      stock={stock}
      onSelect={(stock) => update(changeSeries(state, { stock }))}
    >
      <StockStar stock={stock} />
      <Timeframes options={intervals} value={interval} onChange={selectInterval} />
      {live && isIntraday(interval) && (
        <MinutePeriod
          period={state.minutePeriod}
          select={(minutePeriod) => update(changeSeries(state, { minutePeriod }))}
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
      <Button
        className="quick-test"
        aria-label="현재 구간 백테스트"
        title="현재 구간 백테스트"
        onClick={controls.backtest}
      >
        <Icon name="flask" size={16} />
        <span>백테스트</span>
      </Button>
      <Button className="ask-chart" aria-label="AI 채팅 열기" title="AI 채팅 열기" onClick={ask}>
        <Icon name="chat" />
        AI 채팅
      </Button>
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
              <MenuItem onClick={action(controls.summary)}>
                <Icon name="range" />
                보이는 구간 분석
              </MenuItem>
              <MenuItem onClick={action(controls.backtest)}>
                <Icon name="flask" />
                구간 백테스트
              </MenuItem>
              <MenuItem onClick={action(() => show('display'))}>
                <Icon name="sliders" />
                차트 설정
              </MenuItem>
              <MenuItem onClick={action(() => show('date'))}>
                <Icon name="calendar" />
                날짜로 이동
              </MenuItem>
              <MenuItem onClick={action(() => show('compare'))}>
                <Icon name="compare" />
                종목 · 지수 비교
              </MenuItem>
              <MenuItem onClick={action(() => show('rules'))}>
                <Icon name="indicator" />
                조건 강조{state.rules.length ? ' · ' + state.rules.length : ''}
              </MenuItem>
              <MenuItem onClick={action(controls.events)}>
                <Icon name="book" />
                이벤트 · 노트
              </MenuItem>
              <MenuItem onClick={action(() => show('saved'))}>
                <Icon name="save" />
                차트 저장 · 불러오기
              </MenuItem>
              <MenuItem onClick={action(snapshot)}>
                <Icon name="camera" />
                PNG로 저장
              </MenuItem>
              <MenuItem onClick={action(toggleFull)}>
                <Icon name="maximize" />
                {full ? '전체 화면 종료' : '차트 전체 화면'}
              </MenuItem>
              <hr />
              <ChartTypes {...{ state, changeView, close }} />
            </>
          )
        }}
      </Popover>
    </StockToolbar>
  )
}

export function ChartFooter({
  basisMarks,
  controls,
  candleStatus,
  bars,
  help,
}: {
  controls: Controls
  candleStatus: CandleStatus
  bars: readonly Bar[]
  help: string
  basisMarks: readonly BasisMark[]
}) {
  const { state, changeView, show, comparing } = controls
  const currentScale = comparing ? '백분율' : state.display.scale
  const view = viewport(state, bars.length)
  const first = bars[bars.length - view.offset - view.count],
    last = bars[bars.length - view.offset - 1]
  const dates =
    first &&
    last &&
    dateTime(first.time, state.interval) + ' – ' + dateTime(barEnd(last), state.interval)
  const basisHint = basisMarks.length
    ? '직전 일봉 종가와 등락 기준가가 다른 날 ' +
      number(basisMarks.length) +
      '개 · ' +
      basisMarks
        .slice(0, 3)
        .map((m) => day(m.time))
        .join(', ') +
      ' · 원주가와 일별 누적 비교'
    : undefined
  const all = view.count === bars.length
  const latest = bars.at(-1)
  const minute = isIntraday(state.interval)
  const toss = usesToss(state.interval, state.display)
  const showRange = (count: number) =>
    changeView({ ...viewport({ count, offset: 0 }, bars.length), display: autoPrice })
  return (
    <div className="chart-footer row">
      {[30, 60, 120, 240].map((n) => (
        <Button
          key={n}
          className="quick-range"
          aria-pressed={n === view.count && !all}
          disabled={n > bars.length}
          onClick={() => showRange(n)}
        >
          {n}봉
        </Button>
      ))}
      <Button
        aria-label="전체 기간 보기"
        title={'전체 기간 보기 · ' + number(bars.length) + '봉'}
        aria-pressed={all}
        onClick={() => showRange(bars.length)}
      >
        전체
      </Button>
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
      {hasToss && state.stock.quote && !state.stock.archived && latest && (
        <div className="chart-updates row">
          <LivePrice
            code={state.stock.code}
            candle={{
              ...candleStatus,
              last: barEnd(latest),
              minute,
              toss,
              current:
                toss && (!minute || !state.minutePeriod || state.minutePeriod.latest === today),
            }}
          />
        </div>
      )}
      {help ? (
        <small className="push chart-range">{help} · Esc로 종료</small>
      ) : (
        <Button
          className={'push range-summary' + (basisHint ? ' range-basis' : '')}
          aria-label="화면 구간 분석"
          aria-description={basisHint}
          title={(dates ? dates + ' · ' : '') + (basisHint ?? '수익률·낙폭·거래량 보기')}
          onClick={controls.summary}
          disabled={!first || !last}
        >
          <small className="chart-range">{dates}</small>
          {basisHint ? (
            <span>
              기준가<span> 차이 {number(basisMarks.length)}일 ·</span> 분석
            </span>
          ) : (
            <>
              <Icon name="range" size={14} />
              <span>
                <span>구간 </span>분석
              </span>
            </>
          )}
        </Button>
      )}
      <Popover
        label="가격 축 표시"
        className={comparing ? 'scale-button comparing' : 'scale-button'}
        popupClass="scale-options"
        align="right"
        trigger={
          <>
            {currentScale}
            {comparing && ' · 비교 중'}
            <Icon name="chevron" size={12} />
          </>
        }
      >
        {(close) => (
          <>
            {comparing && <p>{comparisonScaleNote(state.display.scale)}</p>}
            {scales.map((scale) => (
              <MenuItem
                key={scale}

                disabled={comparing}
                aria-pressed={currentScale === scale}
                onClick={() => {
                  changeView({ display: { scale, ...autoPrice } })
                  close()
                }}
              >
                {scale}
              </MenuItem>
            ))}
            <hr />
            <MenuItem
              onClick={() => {
                changeView({ display: autoPrice })
                close()
              }}
            >
              가격 축 자동 맞춤
            </MenuItem>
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
        <MenuItem
          onClick={() => {
            controls.changeView(resetView)
            close()
          }}
        >
          <Icon name="reset" />
          차트 초기화
        </MenuItem>
        <MenuItem
          onClick={() => {
            controls.snapshot()
            close()
          }}
        >
          <Icon name="camera" />
          PNG로 저장
        </MenuItem>
        <MenuItem
          onClick={() => {
            controls.show('display')
            close()
          }}
        >
          <Icon name="sliders" />
          차트 설정
        </MenuItem>
      </Floating>
    </>
  )
}
