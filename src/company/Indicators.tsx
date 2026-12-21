import { memo, useEffect, useMemo, useState } from 'react'
import type { Listing } from '../market/catalog.ts'
import { dayMs } from '../market/series.ts'
import { getBars, hasToss, resources } from '../market/data.ts'
import { day, eok, number, tone } from '../market/format.ts'
import { dailyHistory, quarterReports } from '../market/history.ts'
import { useResource, type StockData } from '../market/useData.ts'
import { receiptUrl, type StockFlow } from '../market/api.ts'
import { useChartDate } from '../market/chartDate.ts'
import { localKey } from '../market/mode.ts'
import { Notice } from '../market/Notice.tsx'
import { eventsFor, styles } from '../chart/events/events.ts'
import { defaultEvents } from '../chart/events/model.ts'
import {
  groups,
  presets,
  metrics,
  history,
  normalize,
  totals,
  changeAt,
  type Point,
  type Key,
  type Basis,
} from './indicators.ts'
import './indicators.css'

const all = Object.keys(metrics) as Key[]
const storage = localKey('company.indicators')
const initial = groups['핵심 지표']!
function saved(): Key[] {
  try {
    const list: unknown = JSON.parse(localStorage.getItem(storage) ?? 'null')
    if (Array.isArray(list) && list.length && list.every((k) => all.includes(k)))
      return [...new Set(list)]
  } catch {
    /* 브라우저 저장소가 차단돼도 현재 창에서 편집할 수 있다. */
  }
  return initial
}
function source(
  stock: Listing,
  data: StockData,
  basis: Basis,
  years: number,
  flows: StockFlow[],
  ranks?: [number, number][],
) {
  const daily = getBars(stock)
  const end = new Date(daily.at(-1)?.time ?? 0)
  end.setUTCFullYear(end.getUTCFullYear() - years)
  const start = years ? end.getTime() : -Infinity
  const bars = daily.filter((b) => b.time >= start - 374 * dayMs)
  if (stock.quote)
    return history(
      bars,
      data.financials.data?.data ?? [],
      data.quarters.data?.data ?? [],
      flows,
      basis,
      undefined,
      start,
      new Map(ranks),
    )
  const shares = (stock.capitalization * 1e8) / stock.price
  const reports = quarterReports(stock).map((r) => ({
    ...r,
    receipt: '',
    consolidated: true,
    net: (r.eps * shares) / 1e8,
  }))
  return history(
    bars.map((b) => ({ ...b, cap: b.close * shares, amount: b.volume * b.close, shares })),
    reports.filter((r) => r.quarter === 4),
    [],
    dailyHistory(stock),
    basis,
    reports,
    start,
  )
}

export function Indicators({ stock, data }: { stock: Listing; data: StockData }) {
  const [years, range] = useState(3)
  const [basis, choose] = useState<Basis>('TTM')
  const [view, show] = useState('추이')
  const [custom, save] = useState(saved)
  const [group, select] = useState(custom === initial ? '핵심 지표' : '직접 선택')
  const [comparison, compare] = useState('주가와 실적')
  const [scale, index] = useState('시작점 100')
  const indexed = scale === '시작점 100'
  const [editing, editMode] = useState(false)
  const [pinned, pin] = useState<number | null>(null)
  const [hover, point] = useState<number | null>(null)
  const remote = useChartDate(stock.code)
  const active = !!stock.quote && hasToss && !stock.archived
  const compareMode = view === '비교'
  const keys = (compareMode ? presets[comparison] : groups[group]) ?? custom
  const showRank = !!stock.quote && keys.includes('rank')
  const ranks = useResource(resources(stock.code).capitalRanks, showRank)
  const flow = useResource(resources(stock.code).flows, active)
  const load = data.quarters.load
  useEffect(() => {
    if (stock.quote) load()
  }, [stock.quote, load])
  const rows = useMemo(
    () => source(stock, data, basis, years, flow.data?.records ?? [], ranks.data),
    [
      stock,
      data.candles.data,
      data.financials.data,
      data.quarters.data,
      basis,
      years,
      flow.data,
      ranks.data,
    ],
  )
  const events = useMemo(
    () =>
      !rows.length
        ? []
        : eventsFor(stock, getBars(stock).slice(-rows.length), '일', false, defaultEvents).filter(
            (e) => e.kind !== '뉴스' && e.time >= rows[0]!.time && e.time <= rows.at(-1)!.time,
          ),
    [rows, stock, data.profile.data, data.filings.data],
  )
  const normalized = useMemo(() => {
    if (!compareMode || scale === '실제 수치') return null
    if (indexed) return normalize(rows, keys)
    return rows.map((r) => ({
      ...r,
      values: Object.fromEntries(keys.map((k) => [k, changeAt(r, k)])),
    }))
  }, [compareMode, indexed, rows, keys, scale])
  const last = rows.length - 1
  const time = pinned ?? hover ?? remote
  const i =
    time == null
      ? last
      : time > (rows[last]?.time ?? 0)
        ? -1
        : rows.findLastIndex((r) => r.time <= time)
  const current = rows[i]
  const first = rows[0],
    end = rows[last]
  function edit(next: Key[]) {
    if (!next.length) return
    save(next)
    if (compareMode) compare('직접 선택')
    else select('직접 선택')
    try {
      localStorage.setItem(storage, JSON.stringify(next))
    } catch {
      /* 현재 세션만 유지 */
    }
  }
  function move(k: Key, delta: number) {
    const next = keys.slice(),
      pos = keys.indexOf(k)
    next.splice(pos, 1)
    next.splice(pos + delta, 0, k)
    edit(next)
  }
  const unit = (k: Key) => (!stock.quote && totals.some((t) => t === k) ? '억' : metrics[k][1])
  const date = (n: number) => rows[n]?.time ?? null
  const cursor = { i, hover: (n: number) => point(date(n)), pin: (n: number) => pin(date(n)) }
  const report = current?.report
  const milestones = useMemo(() => {
    const notes = new Map<number, string>()
    let peak = -Infinity
    rows.forEach((r, j) => {
      const profit = r.report?.profit,
        prev = rows[j - 1]?.report
      if (profit == null || r.report === prev) return
      if (prev?.profit != null && prev.consolidated === r.report?.consolidated) {
        if (prev.profit <= 0 && profit > 0) notes.set(j, '영업이익 흑자 전환')
        else if (prev.profit >= 0 && profit < 0) notes.set(j, '영업이익 적자 전환')
        else if (profit > peak) notes.set(j, '조회 기간 영업이익 최고치 경신')
      }
      peak = Math.max(peak, profit)
    })
    return notes
  }, [rows])
  return (
    <section className="indicators">
      <div className="ind-toolbar">
        <div>
          {['추이', '비교', '표'].map((v) => (
            <button key={v} aria-pressed={view === v} onClick={() => show(v)}>
              {v}
            </button>
          ))}
        </div>
        <div>
          {[1, 3, 5, 10, 0].map((n) => (
            <button
              key={n}
              aria-pressed={years === n}
              onClick={() => {
                range(n)
                pin(null)
              }}
            >
              {n ? n + '년' : '전체'}
            </button>
          ))}
        </div>
      </div>
      <div className="ind-toolbar">
        <select
          aria-label="지표 묶음"
          value={compareMode ? comparison : group}
          onChange={(e) => (compareMode ? compare : select)(e.target.value)}
        >
          {[...Object.keys(compareMode ? presets : groups), '직접 선택'].map((k) => (
            <option key={k}>{k}</option>
          ))}
        </select>
        <select
          aria-label="손익 기준"
          value={basis}
          onChange={(e) => choose(e.target.value as Basis)}
        >
          <option value="TTM">최근 4분기</option>
          {stock.quote && <option>분기</option>}
          <option>연간</option>
        </select>
        {compareMode && (
          <select aria-label="비교 기준" value={scale} onChange={(e) => index(e.target.value)}>
            <option>시작점 100</option>
            <option>실제 수치</option>
            <option>전년 대비</option>
          </select>
        )}
        <button aria-expanded={editing} onClick={() => editMode(!editing)}>
          지표 편집
        </button>
      </div>
      {editing && (
        <div className="ind-editor">
          {keys.map((k, j) => (
            <div className="ind-edit" key={k}>
              {metrics[k][0]}
              <button
                aria-label={metrics[k][0] + ' 위로'}
                disabled={!j}
                onClick={() => move(k, -1)}
              >
                ↑
              </button>
              <button
                disabled={j === keys.length - 1}
                aria-label={metrics[k][0] + ' 아래로'}
                onClick={() => move(k, 1)}
              >
                ↓
              </button>
              <button
                disabled={keys.length === 1}
                onClick={() => edit(keys.filter((x) => x !== k))}
              >
                제거
              </button>
            </div>
          ))}
          <select
            aria-label="지표 추가"
            value=""
            onChange={(e) => edit([...keys, e.target.value as Key])}
          >
            <option value="" disabled>
              ＋ 지표 추가
            </option>
            {all
              .filter((k) => !keys.includes(k))
              .map((k) => (
                <option key={k} value={k}>
                  {metrics[k][0]}
                </option>
              ))}
          </select>
          <button onClick={() => edit(initial)}>기본값 복원</button>
        </div>
      )}
      {stock.quote && (
        <>
          <Notice state={data.candles} source="KRX" />
          <Notice state={data.financials} />
          {showRank && <Notice state={ranks} source="KRX 시총 순위" />}
          {basis !== '연간' && <Notice state={data.quarters} />}
          {active && (
            <>
              <Notice state={flow} source="수급" />
              {flow.data?.warnings.map((w) => (
                <p key={w}>{w}</p>
              ))}
            </>
          )}
        </>
      )}
      {first && end ? (
        <>
          <div className="ind-date">
            <button aria-label="이전 거래일" disabled={i <= 0} onClick={() => pin(date(i - 1))}>
              ‹
            </button>
            <b>{current ? day(current.time) : '기간 밖'}</b>
            <button aria-label="다음 거래일" disabled={i >= last} onClick={() => pin(date(i + 1))}>
              ›
            </button>
            <input
              type="range"
              aria-label="조회 거래일"
              value={Math.max(i, 0)}
              max={last}
              min={0}
              onChange={(e) => pin(date(+e.target.value))}
            />
            <button
              onClick={() => {
                pin(null)
                point(null)
              }}
            >
              {pinned != null ? '고정 해제' : '현재'}
            </button>
          </div>
          <div className="ind-caption">
            <span>{day(first.time)}</span>
            <span>{day(end.time)}</span>
          </div>
          <small>
            손익{' '}
            {report
              ? report.year +
                '년 ' +
                (basis === '연간' ? '' : report.quarter + 'Q · ') +
                (report.consolidated ? '연결' : '별도') +
                ' · ' +
                day(report.time) +
                ' 발표'
              : '—'}{' '}
            · 연간 {current?.annual?.year ?? '—'}
          </small>
          {events.length > 0 && (
            <>
              <div className="ind-events">
                {events.toReversed().map((e, j) => (
                  <button
                    key={j}
                    title={day(e.time) + ' ' + e.title}
                    aria-label={day(e.time) + ' ' + e.title}
                    style={{
                      left: position(e.index, last) + '%',
                      background: styles[e.kind].color,
                    }}
                    onClick={() => pin(date(e.index))}
                  />
                ))}
                {[...milestones].map(([n, title]) => (
                  <button
                    className="ind-milestone"
                    key={'mark' + n}
                    title={day(rows[n]!.time) + ' ' + title}
                    aria-label={day(rows[n]!.time) + ' ' + title}
                    style={{ left: position(n, last) + '%' }}
                    onClick={() => pin(date(n))}
                  />
                ))}
              </div>
              {pinned != null && milestones.get(i)}
              {pinned != null &&
                events
                  .filter((e) => e.index === i)
                  .map((e, j) => (
                    <div key={j}>
                      {e.receipt ? (
                        <a href={receiptUrl(e.receipt)} target="_blank" rel="noreferrer">
                          {e.title} ↗
                        </a>
                      ) : (
                        e.title
                      )}
                    </div>
                  ))}
            </>
          )}
          {view === '표' ? (
            <Heat rows={rows} fields={keys} unit={unit} cursor={cursor} />
          ) : (
            <>
              {compareMode && indexed && !normalized && (
                <p>공통 시작일의 양수 값이 없어 실제 수치로 표시합니다.</p>
              )}
              {normalized && (
                <Combined indexed={indexed} rows={normalized} fields={keys} cursor={cursor} />
              )}
              <div className="ind-caption">
                <span>지표 · 기준일 값</span>
                <span>기간 추이</span>
                <span>전년 대비</span>
              </div>
              {keys.map((k) => (
                <Metric key={k} field={k} rows={rows} unit={unit(k)} cursor={cursor} />
              ))}
            </>
          )}
          <p>
            {!stock.quote ? '예시 자료 · ' : ''}그래프를 클릭하면 날짜가 고정됩니다. 고정을 풀면
            같은 종목의 차트 커서를 따라갑니다. 지표명을 누르면 선택 기간의 분포를 볼 수 있습니다.
          </p>
          <small>
            손익 기준은 매출·영업이익·순이익과 관련 증감률 및 이익률에 적용됩니다. 투자 지표와
            재무상태·현금흐름은 연간 공시 기준입니다. FCF는 영업현금흐름에서 유형자산 취득액을 뺀
            값입니다. 누적 순매수는 선택 기간의 제공분을 합산합니다. 미제공 값과 적자·무이익 PER은
            —로 표시합니다. 점선은 기간 중앙값입니다. 시총 순위는 같은 시장 기준입니다. EV는
            시가총액과 순차입금의 합계, ROIC는 세후영업이익을 기말 자본과 순차입금의 합계로 나눈
            비율입니다. 정정 전 보고서가 없으면 당시 발표값을 복원할 수 없습니다.
          </small>
        </>
      ) : (
        !data.candles.loading && <p>조회 가능한 거래일이 없습니다.</p>
      )}
    </section>
  )
}

type Cursor = { i: number; hover: (n: number) => void; pin: (n: number) => void }
type ChartProps = { rows: Point[]; fields: Key[]; cursor: Cursor }
const colors = ['var(--accent)', '#de9344', '#1bad95', '#9a75df', '#db6288', '#588de4']
const position = (i: number, last: number) => (last ? (100 * i) / last : 50)
const decimal = new Intl.NumberFormat('ko-KR', { maximumFractionDigits: 2 })
function format(value: number | null | undefined, unit: string) {
  if (value == null) return '—'
  if (unit === '억' && Math.abs(value) >= 10000) return eok(value)
  return (unit === '주' ? number(value) : decimal.format(value)) + unit
}
function bounds(values: number[]) {
  const sorted = values.toSorted((a, b) => a - b)
  const middle = Math.floor(sorted.length / 2)
  return {
    min: sorted[0] ?? 0,
    max: sorted.at(-1) ?? 0,
    median: sorted.length
      ? (sorted[middle]! + sorted[Math.floor((sorted.length - 1) / 2)]!) / 2
      : 0,
    sorted,
  }
}
function coordinates(value: number, min: number, max: number) {
  return min === max ? 50 : 94 - (88 * (value - min)) / (max - min)
}
const Lines = memo(function Lines({
  rows,
  fields,
  min,
  max,
  median,
}: {
  rows: Point[]
  fields: Key[]
  min: number
  max: number
  median?: number
}) {
  const y = (v: number) => coordinates(v, min, max)
  return (
    <svg viewBox="0 0 1000 100" preserveAspectRatio="none" aria-hidden="true">
      {median != null && (
        <path
          stroke="var(--muted)"
          opacity=".5"
          strokeDasharray="3 4"
          d={'M0 ' + y(median) + 'h1000'}
        />
      )}
      {min < 0 && max > 0 && <path stroke="var(--muted)" d={'M0 ' + y(0) + 'h1000'} />}
      {fields.map((k, j) => {
        let path = '',
          connected = false
        rows.forEach((r, i) => {
          const v = r.values[k]
          if (v == null) {
            connected = false
            return
          }
          path +=
            (connected ? 'L' : 'M') +
            (10 * position(i, rows.length - 1)).toFixed(2) +
            ' ' +
            y(v).toFixed(2)
          if (!connected && rows[i + 1]?.values[k] == null) path += 'h0.1'
          connected = true
        })
        return (
          <path
            key={k}
            d={path}
            stroke={colors[j % colors.length]}
            strokeWidth="1.7"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        )
      })}
    </svg>
  )
})
function Plot({
  rows,
  fields,
  cursor,
  min,
  max,
  median,
}: ChartProps & { min: number; max: number; median?: number }) {
  const last = rows.length - 1
  const left = position(cursor.i, last) + '%'
  function at(el: HTMLElement, x: number) {
    const rect = el.getBoundingClientRect()
    return Math.max(0, Math.min(last, Math.round((last * (x - rect.left)) / rect.width)))
  }
  return (
    <div
      className="ind-plot"
      onPointerMove={(e) => cursor.hover(at(e.currentTarget, e.clientX))}
      onPointerLeave={() => cursor.hover(-1)}
      onClick={(e) => cursor.pin(at(e.currentTarget, e.clientX))}
    >
      <Lines rows={rows} fields={fields} min={min} max={max} median={median} />
      {cursor.i >= 0 && <i style={{ left }} />}
      {fields.map((k, j) => {
        const v = rows[cursor.i]?.values[k]
        return v == null ? null : (
          <b
            key={k}
            style={{
              left,
              top: coordinates(v, min, max) + '%',
              background: colors[j % colors.length],
            }}
          />
        )
      })}
    </div>
  )
}
function Metric({
  field,
  rows,
  cursor,
  unit,
}: {
  field: Key
  rows: Point[]
  cursor: Cursor
  unit: string
}) {
  const [expanded, toggle] = useState(false)
  const fields = useMemo(() => [field], [field])
  const stats = useMemo(() => bounds(rows.flatMap((r) => r.values[field] ?? [])), [field, rows])
  const row = rows[cursor.i],
    v = row?.values[field]
  const change = changeAt(row, field)
  const suffix = unit === '%' ? '%p' : unit === '배' || unit === '위' ? unit : '%'
  const rank =
    !expanded || v == null
      ? null
      : Math.round((100 * stats.sorted.filter((n) => n <= v).length) / stats.sorted.length)
  return (
    <div className="ind-metric">
      <div className="ind-grid">
        <button aria-expanded={expanded} onClick={() => toggle(!expanded)}>
          {metrics[field][0]}
          <strong>{format(v, unit)}</strong>
        </button>
        {stats.sorted.length ? (
          <Plot rows={rows} fields={fields} cursor={cursor} {...stats} />
        ) : (
          <small>자료 없음</small>
        )}
        <span className={tone(change ?? 0)}>
          {change != null && change > 0 ? '+' : ''}
          {format(change, suffix)}
        </span>
      </div>
      {expanded && (
        <div className="ind-stats">
          {stats.sorted.length ? (
            <>
              <span>최저 {format(stats.min, unit)}</span>
              <span>중앙값 {format(stats.median, unit)}</span>
              <span>최고 {format(stats.max, unit)}</span>
              {rank != null && <span>현재 값 이하 {rank}%</span>}
            </>
          ) : (
            '선택 기간에 제공된 자료가 없습니다.'
          )}
        </div>
      )}
    </div>
  )
}
function Combined({ rows, fields, cursor, indexed }: ChartProps & { indexed: boolean }) {
  const stats = useMemo(
    () => bounds(rows.flatMap((r) => fields.flatMap((k) => r.values[k] ?? []))),
    [rows, fields],
  )
  return (
    <div className="ind-combined">
      <div className="ind-caption">
        <span>최저 {format(stats.min, '')}</span>
        <span>최고 {format(stats.max, '')}</span>
      </div>
      <Plot rows={rows} fields={fields} cursor={cursor} {...stats} median={indexed ? 100 : 0} />
      <div className="ind-stats">
        {fields.map((k, i) => (
          <span key={k} style={{ color: colors[i % colors.length] }}>
            {metrics[k][0]}{' '}
            {format(
              rows[cursor.i]?.values[k],
              indexed
                ? ''
                : metrics[k][1] === '%'
                  ? '%p'
                  : metrics[k][1] === '배' || metrics[k][1] === '위'
                    ? metrics[k][1]
                    : '%',
            )}
          </span>
        ))}
      </div>
    </div>
  )
}
function Heat({ rows, fields, cursor, unit }: ChartProps & { unit: (k: Key) => string }) {
  const ends = useMemo(() => {
    const columns = new Map<number, number>()
    rows.forEach((r, i) => {
      const d = new Date(r.time)
      columns.set(d.getUTCFullYear() * 4 + Math.floor(d.getUTCMonth() / 3), i)
    })
    const indices = [...columns.values()]
    if (cursor.i >= 0 && !indices.includes(cursor.i)) indices.push(cursor.i)
    return indices.sort((a, b) => b - a)
  }, [rows, cursor.i])
  return (
    <div className="ind-table">
      <table>
        <thead>
          <tr>
            <th>분기 말·선택일</th>
            {ends.map((i) => (
              <th key={i}>
                <button aria-pressed={cursor.i === i} onClick={() => cursor.pin(i)}>
                  {day(rows[i]!.time).slice(2)}
                </button>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {fields.map((k) => {
            const values = ends.map((i) => rows[i]!.values[k])
            const { min, max } = bounds(values.flatMap((v) => v ?? []))
            return (
              <tr key={k}>
                <th>
                  {metrics[k][0]} ({unit(k)})
                </th>
                {values.map((v, j) => (
                  <td
                    key={j}
                    style={{
                      background:
                        v == null
                          ? ''
                          : 'color-mix(in srgb, var(--accent) ' +
                            (max === min ? 10 : 4 + (26 * (v - min)) / (max - min)) +
                            '%,transparent)',
                    }}
                  >
                    {v == null ? '—' : decimal.format(v)}
                  </td>
                ))}
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}
