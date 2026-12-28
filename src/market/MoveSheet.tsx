import { useState, useMemo, useRef } from 'react'
import { Button, IconButton, Select, Segmented, useSize } from '@/ui'
import type { Listing } from './catalog.ts'
import { day, number, tone } from './format.ts'
import { CsvButton } from './CsvButton.tsx'
import type { Market } from './rankings.ts'
import { HistoryGap, Notice } from './Notice.tsx'
import { useResource } from './useData.ts'
import {
  moveSource,
  moveTable,
  moveText,
  moveViews,
  type MoveHistory,
  type MoveTable,
  type MoveView,
} from './dailyMoves.ts'
import { MoveGrid, type CellIndex } from './MoveGrid.tsx'
import { moveCsv } from './moveExport.ts'
import './moveSheet.css'

export type MoveProps = {
  market: Market
  time: number
  stocks: readonly Listing[]
  order: string
  watch: boolean
  chart: (stock: Listing, time: number) => void
  visit: (time: number) => void
}

const pageSize = 10
const widths = ['5일', '10일', '20일'] as const

function Readout({
  data,
  active,
  chart,
  visit,
}: Pick<MoveProps, 'chart' | 'visit'> & { data: MoveTable; active: CellIndex }) {
  const row = data.rows[active.row]!,
    col = data.columns[active.col]!,
    cell = row.cells[active.col]!
  return (
    <section className="move-readout" aria-label="선택한 날짜와 종목">
      <div className="row wrap">
        <b>{day(col.time)}</b>
        <strong>{row.stock.name}</strong>
        <small>
          {cell.market} · {row.stock.code}
        </small>
        <div className="row push">
          <Button size="sm" icon="grid" onClick={() => visit(col.time)}>
            이날 시장
          </Button>
          <Button
            size="sm"
            icon="chart"
            variant="secondary"
            disabled={!!cell.reason}
            onClick={() => chart(row.stock, col.time)}
          >
            이날 차트
          </Button>
        </div>
      </div>
      <div className="row wrap move-stats" aria-live="polite">
        <span>
          등락률 <b className={tone(cell.rate)}>{cell.reason || moveText(cell.rate)}</b>
        </span>
        <span>
          {data.market} 중앙값 <b>{moveText(col.market.value)}</b>{' '}
          <small>{number(col.market.count)}종목</small>
        </span>
        <span>
          차이 <b className={tone(cell.gap)}>{moveText(cell.gap, '%p')}</b>
        </span>
      </div>
      <div className="row wrap">
        <span>
          표 중앙값 <b>{moveText(col.rate)}</b> · 시장과 <b>{moveText(col.gap, '%p')}</b> 차이
        </span>
        <small>
          상승 {col.group.up} · 보합 {col.group.flat} · 하락 {col.group.down}
          {col.group.count < data.rows.length && ' · 제외 ' + (data.rows.length - col.group.count)}
        </small>
        <small className="push">
          {col.published ? '등락률 공표값' : '종가와 전일 대비로 계산'}
        </small>
      </div>
    </section>
  )
}

type Prepared = MoveProps & { history: MoveHistory }
function Control({ history, stocks, order, watch, chart, visit }: Prepared) {
  const [first, setFirst] = useState(0)
  const [offset, setOffset] = useState(0)
  const [period, setPeriod] = useState<(typeof widths)[number]>(() =>
    window.innerWidth < 660 ? '5일' : '10일',
  )
  const [view, setView] = useState<MoveView>('하루 등락률')
  const [choice, setChoice] = useState<{ code: string; time: number } | null>(null)
  const [complete, setComplete] = useState(false)
  const node = useRef<HTMLDivElement>(null)
  const { width } = useSize(node)
  const span = Number.parseInt(period, 10)
  const start = Math.min(first, Math.floor((stocks.length - 1) / pageSize) * pageSize)
  const data = useMemo(() => {
    try {
      return moveTable(history, stocks.slice(start, start + pageSize), offset, span, complete)
    } catch {
      return null
    }
  }, [history, stocks, start, offset, span, complete])
  if (!data)
    return <p role="alert">표와 기준일 시세가 일치하지 않아요. 시장 목록을 다시 열어 주세요.</p>
  const col = data.columns.findIndex((c) => c.time === choice?.time)
  const active = {
    row: Math.max(
      0,
      data.rows.findIndex((r) => r.stock.code === choice?.code),
    ),
    col: col < 0 ? data.columns.length - 1 : col,
  }
  const setCell = ({ row, col }: CellIndex) =>
    setChoice({ code: data.rows[row]!.stock.code, time: data.columns[col]!.time })
  const pages = Math.ceil(stocks.length / pageSize)
  const group = (pos: number) =>
    number(pos + 1) + '–' + number(Math.min(pos + pageSize, stocks.length))
  const turn = (pos: number) => {
    setFirst(pos)
    setChoice(null)
    setComplete(false)
  }
  const move = (pos: number) => {
    setOffset(pos)
    setComplete(false)
  }
  const end = data.columns.at(-1)!.time,
    begin = data.columns[0]!.time
  const compact = width < 190 + data.columns.length * 60
  const gap = view === '시장과 차이'
  const tally = gap ? data.above : data.up
  return (
    <div className="move-sheet" ref={node}>
      <div className="row wrap move-controls">
        <b>
          {day(data.latest)} 기준 · {data.market}
        </b>
        <small>
          {watch ? '관심 ' : ''}
          {number(stocks.length)}종목 · {order}
        </small>
        {pages > 1 && (
          <div className="row push move-pages">
            <IconButton
              icon="forward"
              className="previous-day"
              label="이전 종목 묶음"
              disabled={start === 0}
              onClick={() => turn(start - pageSize)}
            />
            <Select
              aria-label="표에 표시할 종목"
              value={start}
              onChange={(e) => turn(Number(e.target.value))}
            >
              {Array.from({ length: pages }, (_, i) => (
                <option key={i} value={i * pageSize}>
                  {group(i * pageSize)}번째
                </option>
              ))}
            </Select>
            <IconButton
              icon="forward"
              label="다음 종목 묶음"
              disabled={start + pageSize >= stocks.length}
              onClick={() => turn(start + pageSize)}
            />
          </div>
        )}
        <CsvButton
          label="일별 등락표"
          title={
            '현재 표시한 ' +
            data.rows.length +
            '종목의 ' +
            data.columns.length +
            '일 등락률과 시장 비교 저장'
          }
          disabled={false}
          filename={
            'StockDeck-일별등락표-' +
            data.market +
            '-' +
            day(begin) +
            '-' +
            day(end) +
            '-' +
            group(start) +
            (data.fixed ? '-매일관측' : '') +
            '.csv'
          }
          contents={() => moveCsv(data, start, order)}
        />
      </div>
      <div className="row wrap move-controls">
        <Segmented label="등락표 수치" options={moveViews} value={view} onChange={setView} />
        <Segmented
          label="표시 거래일 수"
          options={widths}
          value={period}
          onChange={(p) => {
            setPeriod(p)
            setOffset(0)
            setComplete(false)
          }}
        />
        <div className="row push">
          <IconButton
            icon="forward"
            className="previous-day"
            label="앞선 거래일 묶음"
            disabled={offset + span >= history.dates.length}
            onClick={() => move(offset + span)}
          />
          <b>
            {day(begin)} – {day(end).slice(day(begin).slice(0, 4) === day(end).slice(0, 4) ? 5 : 0)}
          </b>
          <IconButton
            icon="forward"
            label="다음 거래일 묶음"
            disabled={!offset}
            onClick={() => move(offset - span)}
          />
        </div>
      </div>
      {data.complete < data.size && (
        <div className="row wrap move-sample">
          <small>
            {data.size}종목 중 {data.size - data.complete}종목은 등락률이 없는 날이 있어요.
          </small>
          {data.complete > 0 && (
            <Button
              size="sm"
              variant="secondary"
              aria-pressed={data.fixed}
              onClick={() => setComplete(!data.fixed)}
            >
              매일 자료가 있는 {data.complete}종목만
            </Button>
          )}
        </div>
      )}
      <Readout {...{ data, active, chart, visit }} />
      <MoveGrid {...{ data, view, active, compact }} select={setCell} />
      <div className="row wrap move-summary">
        <span>
          표 중앙값이 {gap ? '시장보다 높은 날' : '양수인 날'}{' '}
          <b>
            {tally.positive} / {tally.count}일
          </b>
        </span>
        <small className="push">칸을 누르거나 방향키로 이동</small>
      </div>
      <small className="move-key">
        <b className="up">▲ {gap ? '시장 상회' : '상승'}</b> ·{' '}
        <b className="down">▼ {gap ? '시장 하회' : '하락'}</b> · 0 {gap ? '동일' : '보합'} · ±5
        {gap ? '%p' : '%'}까지 색이 진해져요 · 미거래(미) · 등락률 미제공(?) · 자료 없음(—)
      </small>
      <HistoryGap data={history} />
      <small>
        기준일의 목록 순서로 최대 {pageSize}종목씩 고정해요. 표 중앙값은 화면에 나온 종목, 시장
        중앙값은 그날 {data.market}의 거래 종목 중 등락률이 있는 종목으로 계산해요. 마지막 열은{' '}
        {gap ? '시장 중앙값을 웃돈 날' : '오른 날'}을 비교 가능한 날과 함께 표시해요.
      </small>
    </div>
  )
}

export default function MoveSheet(props: MoveProps) {
  const { time, market } = props
  const state = useResource(
    useMemo(() => moveSource(time, market), [time, market]),
    true,
  )
  if (!state.data || state.error) return <Notice source="종목별 하루 등락률" state={state} />
  return <Control {...props} history={state.data} />
}
