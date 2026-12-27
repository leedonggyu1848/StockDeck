import { useMemo } from 'react'
import { useVisitState } from './visits.tsx'
import { Segmented, Button } from '@/ui'
import { movePoint } from '../ui/movePoint.ts'
import { listings, type Listing } from '../market/catalog.ts'
import type { MarketContext } from '../market/context.ts'
import { currentPeriod, resources } from '../market/data.ts'
import { day, number, tone } from '../market/format.ts'
import { CsvButton } from '../market/CsvButton.tsx'
import { positionCsv } from './positionExport.ts'
import { Notice, HistoryGap } from '../market/Notice.tsx'
import { storedSessions, tradingDates } from '../market/sessions.ts'
import { useResource } from '../market/useData.ts'
import { ownHistory } from './positionHistory.ts'
import {
  fieldNote,
  metricLabel,
  positionRows,
  rankLabel,
  rankText,
  type PositionRow,
} from './positionDisplay.ts'
import {
  peerSet,
  positionScopes,
  type Position,
  type PositionSet,
  type PositionField,
} from './stockPosition.ts'
import './positionSheet.css'

function Rail({ point }: { point: Position | null }) {
  if (!point || !Number.isFinite(point.midpoint)) return <small>{rankText(point)}</small>
  return (
    <span className="position-mark">
      <i>
        {point.ties > 1 && (
          <i style={{ left: point.start + '%', width: point.end - point.start + '%' }} />
        )}
        <b style={{ left: point.midpoint + '%' }} />
      </i>
      <span>
        {rankText(point)} <small>/ {number(point.count)}</small>
      </span>
    </span>
  )
}
const unit = (index: number) => (index === 2 ? '일' : '종목')
function Matrix({
  rows,
  chosen,
  select,
  market,
  n,
}: {
  rows: PositionRow[]
  chosen: PositionField
  select: (field: PositionField) => void
  market: string
  n: number
}) {
  return (
    <div role="group" aria-label="지표별 종목 위치" className="position-matrix">
      <div className="position-line" aria-hidden="true">
        <span>
          지표 <small>· 기준일 값</small>
        </span>
        <span>{market}</span>
        <span>
          <span>같은 </span>시총 구간
        </span>
        <span>최근 {n}일</span>
      </div>
      {rows.map(({ field, value, positions }, i) => (
        <Button
          key={field}
          aria-pressed={chosen === field}
          aria-label={[
            field,
            metricLabel(field, value),
            ...positions.map((p, j) => positionScopes[j] + ' ' + rankLabel(p, unit(j))),
          ].join(' · ')}
          className="position-line"
          tabIndex={chosen === field ? 0 : -1}
          onClick={() => select(field)}
          onKeyDown={(e) => movePoint(e, i, (k) => select(rows[k]!.field), 'list')}
        >
          <span>
            <span>{field}</span>
            <b className={field.endsWith('등락률') ? tone(value) : ''}>
              {metricLabel(field, value)}
            </b>
          </span>
          {positions.map((p, j) => (
            <Rail key={positionScopes[j]} point={p} />
          ))}
        </Button>
      ))}
    </div>
  )
}

function Summary({ row, market }: { row: PositionRow; market: string }) {
  const [peers, , own] = row.positions
  return (
    <section className="position-reading" aria-live="polite" aria-label="선택 지표 해석">
      <p>
        <b>
          {row.field} {metricLabel(row.field, row.value)}
        </b>{' '}
        {fieldNote[row.field]}
      </p>
      <p>
        {peers?.rank && peers.count > 1 ? (
          <>
            {market} {number(peers.count)}종목 중 <b>{rankText(peers)}</b>예요.{' '}
          </>
        ) : (
          '시장 순위를 비교할 자료가 부족해요. '
        )}
        {own?.rank && own.count > 1 ? (
          <>
            이 종목의 기록 {number(own.count)}일 중
            {own.higher > 0 ? (
              <>
                {' '}
                기준일보다 높은 날은 <b>{number(own.higher)}일</b>이에요.
              </>
            ) : (
              <>
                {' '}
                기준일이 <b>{own.ties > 1 ? '공동 ' : ''}최고</b>예요.
              </>
            )}
          </>
        ) : (
          '이 종목의 과거 순위를 비교할 자료가 부족해요.'
        )}
      </p>
    </section>
  )
}

function Detail({ row, sets }: { row: PositionRow; sets: (PositionSet | null)[] }) {
  return (
    <section aria-label={row.field + ' 분포'} className="position-detail">
      <div>
        <b>{row.field}</b>
        <span>낮은 쪽 10%</span>
        <span>중앙값</span>
        <span>높은 쪽 10%</span>
      </div>
      {row.positions.map((p, j) => {
        const set = sets[j]
        if (!p || !set) return null
        const label = (v: number) => (p.count > 1 ? metricLabel(row.field, v) : '—')
        return (
          <div key={set.scope}>
            <span>
              {set.label}
              <small>
                {rankLabel(p, unit(j))}
                {p.missing > 0 ? ' · 자료 부족 ' + number(p.missing) + unit(j) : ''}
              </small>
            </span>
            <span>{label(p.low)}</span>
            <b>{label(p.median)}</b>
            <span>{label(p.high)}</span>
          </div>
        )
      })}
    </section>
  )
}

export default function PositionSheet({
  stock,
  context,
}: {
  stock: Listing
  context: MarketContext
}) {
  const [period, setPeriod] = useVisitState('positionSpan', '250일')
  const n = period === '250일' ? 250 : 60
  const [chosen, setChosen] = useVisitState('positionField', '거래대금')
  const sessions = useResource(storedSessions, true)
  const candles = useResource(resources(stock.code).candles, true)
  const bars = candles.data?.get('일')
  const missing = useMemo(() => {
    if (!bars?.length || !sessions.data) return false
    const dates = new Set(bars.map((b) => b.time))
    return tradingDates(sessions.data, currentPeriod())
      .slice(-310)
      .some((t) => t > bars[0]!.time && !dates.has(t))
  }, [bars, sessions.data])
  const supplement = useResource(resources(stock.code).nonBarPrices, missing)
  const peers = useMemo(() => peerSet(stock, listings, context, '같은 시장'), [stock, context])
  const group = useMemo(() => peerSet(stock, listings, context, '같은 시총 구간'), [stock, context])
  const history = useMemo(
    () =>
      bars && sessions.data && (!missing || supplement.data)
        ? ownHistory(
            stock,
            bars,
            sessions.data,
            currentPeriod().oldest,
            n,
            missing ? supplement.data : undefined,
          )
        : null,
    [bars, sessions.data, stock, n, missing, supplement.data],
  )
  const own = sessions.error || candles.error ? null : (history?.set ?? null)
  const sets = useMemo(() => [peers, group, own], [peers, group, own])
  const rows = useMemo(() => positionRows(sets), [sets])
  if (!peers) return <p role="alert">기준일 시세와 시장 자료를 확인하세요.</p>
  const row = rows.find((r) => r.field === chosen)!
  return (
    <div className="position-sheet">
      <div className="row wrap position-controls">
        <b>KRX · {day(peers.selected.time)}</b>
        <div className="row push">
          <small>과거 비교</small>
          <Segmented
            label="과거 비교 기간"
            options={['60일', '250일'] as const}
            value={period}
            onChange={setPeriod}
          />
        </div>
        <CsvButton
          label="종목 위치"
          disabled={!own}
          title={
            own
              ? '여덟 지표의 순위, 비교 대상 수와 분포를 저장해요.'
              : '종목 과거 기록을 확인한 뒤 저장할 수 있어요.'
          }
          filename={
            'StockDeck-' +
            stock.code +
            '-종목위치-' +
            own?.readings.length +
            '일-' +
            day(peers.selected.time) +
            '.csv'
          }
          contents={() => positionCsv(rows, sets)}
        />
      </div>
      <HistoryGap data={context} />
      <Notice source="KRX 거래일" state={sessions} />
      <Notice source="KRX 일봉" state={candles} />
      {missing && <Notice source="일봉이 비어 있는 날의 공표 가격" state={supplement} />}
      {history?.issue && <small role="status">{history.issue}</small>}
      {!group && <small>시가총액이 없어 같은 시총 구간과 비교할 수 없어요.</small>}
      <Summary row={row} market={stock.market} />
      <small>
        오른쪽일수록 값이 커요. 세로선은 중간 순위예요. 지표를 누르면 아래에 분포가 보여요.
      </small>
      <Matrix
        rows={rows}
        chosen={chosen}
        select={setChosen}
        market={stock.market}
        n={own?.readings.length ?? n}
      />
      <Detail row={row} sets={sets} />
      <details>
        <summary>비교 범위와 계산 방법</summary>
        <p>
          시장은 기준일에 거래된 같은 시장 종목이고 시총 구간은 그중 시가총액이 같은 구간인
          종목이에요. 하한을 포함하고 상한은 제외해요. 과거는 기준일 포함 최근 {n}거래일이에요. 각
          비교에 이 종목의 기준일 값을 포함해요.
        </p>
        <p>
          값이 큰 순서로 순위를 매겨요. 계산값은 소수점 여덟째 자리까지 비교해요. 같은 값은 공동
          순위로 세고 가운데에 점을 찍어요. 분포 표의 10%는 값을 작은 순서대로 놓고 10%, 90% 위치의
          두 이웃 값 사이를 나눠 구한 경계예요.
        </p>
        <p>
          자료가 없는 항목은 지표별로 제외해요. 과거 등락률은 일봉의 종가와 등락 기준가로 계산해요.
          기간 등락률은 양 끝에 거래 일봉이 있어야 해요. 중간의 미거래일은 공표 가격이 있으면
          반영해요. 거래대금 배수는 직전 20거래일 중 일봉이 하나라도 빠지면 비워요.
        </p>
        <small>금융위원회 주식시세정보 · KRX 원주가 · StockDeck 계산</small>
      </details>
    </div>
  )
}
