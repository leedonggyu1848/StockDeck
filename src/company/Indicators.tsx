import { Select, Slider, Button, IconButton } from '@/ui'
import { useMemo, useState } from 'react'
import { useVisitState } from './visits.tsx'
import type { Listing } from '../market/catalog.ts'
import { day } from '../market/format.ts'
import type { StockData } from '../market/useData.ts'
import { receiptUrl } from '../market/api.ts'
import { useChartDate } from '../market/chartDate.ts'
import { ArchivePicker } from '../market/ArchivePicker.tsx'
import { Notice } from '../market/Notice.tsx'
import { styles } from '../chart/events/events.ts'
import { flowKinds, groups, presets, metrics, totals, type Key, type Basis } from './indicators.ts'
import { useIndicatorData } from './useIndicatorData.ts'
import { useIndicatorPreferences } from './useIndicatorPreferences.ts'
import { profitMilestones, comparisonRows, indicatorIndex } from './indicatorAnalysis.ts'
import { Heat, Combined, Metric, position } from './IndicatorCharts.tsx'
import './indicators.css'

export function Indicators({
  stock,
  data,
  maximize,
}: {
  stock: Listing
  data: StockData
  maximize?: () => void
}) {
  const [settings, setSettings] = useState(false)
  const [years, setYears] = useVisitState('years', 3)
  const [basis, setBasis] = useVisitState('basis', 'TTM')
  const [view, setView] = useVisitState('view', '추이')
  const [scale, setScale] = useVisitState('scale', '시작점 100')
  const indexed = scale === '시작점 100'
  const [editing, setEditing] = useState(false)
  const [pinned, setPinned] = useVisitState('pinned', null)
  const [hover, setHover] = useState<number | null>(null)
  const remote = useChartDate(stock.code)

  const compareMode = view === '비교'
  const preferences = useIndicatorPreferences(compareMode)
  const { keys, selection, setSelection } = preferences
  const values = useIndicatorData(stock, data, basis, years, keys)
  const { rows, events, flowBlocked, emptyReason, archives } = values
  const pendingYears = archives.filter(({ source }) => !source.read().data).length
  const visibleKeys =
    flowBlocked && selection === '핵심 지표' ? keys.filter((k) => !flowKinds[k]) : keys
  const normalized = useMemo(
    () => (compareMode ? comparisonRows(rows, keys, scale) : null),
    [compareMode, rows, keys, scale],
  )
  const milestones = useMemo(() => profitMilestones(rows), [rows])
  const last = rows.length - 1
  const i = indicatorIndex(rows, pinned ?? hover ?? remote)
  const current = rows[i]
  const first = rows[0],
    end = rows[last]
  const unit = (k: Key) => (!stock.quote && totals.some((t) => t === k) ? '억' : metrics[k][1])
  const date = (n: number) => rows[n]?.time ?? null
  const cursor = {
    i,
    hover: (n: number) => setHover(date(n)),
    pin: (n: number) => setPinned(date(n)),
  }
  const report = current?.report
  const summary = compareMode ? scale : basis === 'TTM' ? '최근 4분기' : basis
  return (
    <section className="indicators" data-settings={settings}>
      <div className="ind-toolbar ind-main">
        <div>
          {['추이', '비교', '표'].map((v) => (
            <Button key={v} aria-pressed={view === v} onClick={() => setView(v)}>
              {v}
            </Button>
          ))}
        </div>
        <div>
          {[1, 3, 5, 10, 0].map((n) => (
            <Button
              key={n}
              aria-pressed={years === n}
              onClick={() => {
                setYears(n)
                setPinned(null)
              }}
            >
              {n ? n + '년' : '전체'}
            </Button>
          ))}
        </div>
        <Select
          variant="compact"
          aria-label="지표 묶음"
          value={selection}
          onChange={(e) => setSelection(e.target.value)}
        >
          {[...Object.keys(compareMode ? presets : groups), '직접 선택'].map((k) => (
            <option key={k}>{k}</option>
          ))}
        </Select>
      </div>
      <div className="ind-context">
        {archives.length > 0 && (
          <details className="ind-archives">
            <summary>
              {pendingYears
                ? '과거 공시 · ' + pendingYears + '개 연도 미반영'
                : '과거 공시 · 모두 반영됨'}
            </summary>
            <ArchivePicker archives={archives} />
          </details>
        )}
        <span className="ind-tools">
          <Button
            icon="sliders"
            aria-label="지표 설정"
            aria-description={summary}
            title={'지표 설정 · ' + summary}
            aria-expanded={settings}
            onClick={() => setSettings(!settings)}
          >
            {summary}
          </Button>
          {maximize && <IconButton label="지표 추이 확대" icon="maximize" onClick={maximize} />}
        </span>
      </div>
      <div className="ind-toolbar ind-options">
        <Select
          variant="compact"
          aria-label="손익 기준"
          value={basis}
          onChange={(e) => setBasis(e.target.value as Basis)}
        >
          <option value="TTM">최근 4분기</option>
          {stock.quote && <option>분기</option>}
          <option>연간</option>
        </Select>
        {compareMode && (
          <Select
            variant="compact"
            aria-label="비교 기준"
            value={scale}
            onChange={(e) => setScale(e.target.value)}
          >
            <option>시작점 100</option>
            <option>실제 수치</option>
            <option>전년 대비</option>
          </Select>
        )}
        <Button aria-expanded={editing} onClick={() => setEditing(!editing)}>
          지표 편집
        </Button>
      </div>
      {editing && <IndicatorEditor {...preferences} />}
      {stock.quote && <IndicatorNotices data={data} basis={basis} values={values} />}
      {first && end ? (
        <>
          <div className="ind-header">
            <div className="ind-date">
              <Button
                aria-label="이전 거래일"
                disabled={i <= 0}
                onClick={() => setPinned(date(i - 1))}
              >
                ‹
              </Button>
              <b>{current ? day(current.time) : '기간 밖'}</b>
              <Button
                aria-label="다음 거래일"
                disabled={i >= last}
                onClick={() => setPinned(date(i + 1))}
              >
                ›
              </Button>
              <Slider
                aria-label="조회 거래일"
                aria-valuetext={current ? day(current.time) : '기간 밖'}
                title={day(first.time) + ' – ' + day(end.time)}
                value={Math.max(i, 0)}
                max={last}
                min={0}
                onChange={(e) => setPinned(date(+e.target.value))}
              />
              <Button
                onClick={() => {
                  setPinned(null)
                  setHover(null)
                }}
              >
                {pinned != null ? '고정 해제' : '현재'}
              </Button>
            </div>
            <div className="ind-caption ind-options">
              <span>{day(first.time)}</span>
              <span>{day(end.time)}</span>
            </div>
            <small className="ind-options">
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
            <div className="ind-caption ind-columns">
              {view === '추이' && <span>지표 · 기준일 값</span>}
              {events.length > 0 ? (
                <div className="ind-events">
                  {events.toReversed().map((e, j) => (
                    <Button
                      key={j}
                      title={day(e.time) + ' ' + e.title}
                      aria-label={day(e.time) + ' ' + e.title}
                      style={{
                        left: position(e.index, last) + '%',
                        background: styles[e.kind].color,
                      }}
                      onClick={() => setPinned(date(e.index))}
                    />
                  ))}
                  {[...milestones].map(([n, title]) => (
                    <Button
                      className="ind-milestone"
                      key={'mark' + n}
                      title={day(rows[n]!.time) + ' ' + title}
                      aria-label={day(rows[n]!.time) + ' ' + title}
                      style={{ left: position(n, last) + '%' }}
                      onClick={() => setPinned(date(n))}
                    />
                  ))}
                </div>
              ) : (
                view === '추이' && <span>기간 추이</span>
              )}
              {view === '추이' && <span>전년 대비</span>}
            </div>
          </div>
          {events.length > 0 && (
            <>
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
            <Heat
              rows={rows}
              fields={visibleKeys}
              unit={unit}
              cursor={cursor}
              emptyReason={emptyReason}
            />
          ) : (
            <>
              {compareMode && indexed && !normalized && (
                <p>공통 시작일의 양수 값이 없어 실제 수치로 표시합니다.</p>
              )}
              {normalized && (
                <Combined indexed={indexed} rows={normalized} fields={keys} cursor={cursor} />
              )}
              {compareMode && (
                <div className="ind-caption">
                  <span>지표 · 기준일 값</span>
                  <span>기간 추이</span>
                  <span>전년 대비</span>
                </div>
              )}
              {visibleKeys.map((k) => (
                <Metric
                  key={k}
                  field={k}
                  rows={rows}
                  unit={unit(k)}
                  cursor={cursor}
                  empty={emptyReason(k)}
                />
              ))}
            </>
          )}
          {flowBlocked && <FlowHelp reason={flowBlocked} fields={keys} />}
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

function IndicatorEditor({
  keys,
  edit,
  move,
  all,
  initial,
}: ReturnType<typeof useIndicatorPreferences>) {
  return (
    <div className="ind-editor ind-options">
      {keys.map((k, j) => (
        <div className="ind-edit" key={k}>
          {metrics[k][0]}
          <Button aria-label={metrics[k][0] + ' 위로'} disabled={!j} onClick={() => move(k, -1)}>
            ↑
          </Button>
          <Button
            disabled={j === keys.length - 1}
            aria-label={metrics[k][0] + ' 아래로'}
            onClick={() => move(k, 1)}
          >
            ↓
          </Button>
          <Button disabled={keys.length === 1} onClick={() => edit(keys.filter((x) => x !== k))}>
            제거
          </Button>
        </div>
      ))}
      <Select
        variant="compact"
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
      </Select>
      <Button onClick={() => edit(initial)}>기본값 복원</Button>
    </div>
  )
}

function FlowHelp({ reason, fields }: { reason: string; fields: Key[] }) {
  const locked = fields.filter((k) => flowKinds[k])
  return (
    <details className="ind-flow-help">
      <summary>
        수급 지표 {locked.length}개 · {reason}
      </summary>
      <b>{locked.map((k) => metrics[k][0]).join(' · ')}</b>
      {reason === '토스증권 연결 필요' && (
        <p>
          서버에 토스증권 Open API의 <code>TOSS_CLIENT_ID</code>와 <code>TOSS_CLIENT_SECRET</code>을
          함께 설정하세요. 서버를 다시 시작한 뒤 새로고침하고 하단 데이터 관리에서 연결 설정을
          확인하세요.
        </p>
      )}
    </details>
  )
}

function IndicatorNotices({
  data,
  basis,
  values,
}: {
  data: StockData
  basis: Basis
  values: ReturnType<typeof useIndicatorData>
}) {
  const { full, showFlows, flow, showRank, ranks } = values

  return (
    <>
      <Notice state={data.candles} source="KRX" />
      <Notice state={data.financials} />
      <Notice state={data.profile} source="OpenDART 공시" />
      {full && (
        <>
          {!data.filings.data && (
            <small>최근 1년 공시 일부만 반영됨 · {data.profile.data?.data.filings.length}건</small>
          )}
          <Notice state={data.filings} source="OpenDART 최근 1년 전체 공시" />
        </>
      )}
      {showRank && <Notice state={ranks} source="KRX 시총 순위" />}
      {basis !== '연간' && <Notice state={data.quarters} />}
      {showFlows && (
        <>
          <Notice state={flow} source="수급" />
          {flow.data?.warnings.map((w) => (
            <p key={w}>{w}</p>
          ))}
          {!!flow.data?.warnings.length && !flow.error && (
            <Button disabled={flow.loading} onClick={flow.retry}>
              {flow.loading ? '수급 조회 중…' : '수급 다시 시도'}
            </Button>
          )}
        </>
      )}
    </>
  )
}
