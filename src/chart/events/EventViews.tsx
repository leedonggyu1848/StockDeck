import { live } from '../../market/mode.ts'
import { useEffect, useState } from 'react'
import { hasMoreFilings, recentFilingStart, type FilingArchive } from '../../market/data.ts'
import { tradingDay } from '../../market/series.ts'
import { receiptUrl } from '../../market/api.ts'
import { Notice } from '../../market/Notice.tsx'
import type { StockData } from '../../market/useData.ts'
import { day } from '../../market/format.ts'
import { Dialog } from '../../ui/Dialog.tsx'
import { IconButton } from '../../ui/Icon.tsx'
import { eventKinds, type Events, type Memo } from './model.ts'
import { dateTime, styles, type ChartEvent } from './events.ts'
import './events.css'

function ArchivePicker({ archives }: { archives: FilingArchive[] }) {
  return (
    <>
      <small>1년보다 오래된 공시는 연도별로 불러올 수 있어요.</small>
      <div className="row wrap">
        {archives.map(({ year, source }) => {
          const { data, loading } = source.read()
          return (
            <button key={year} disabled={loading || !!data} onClick={source.load}>
              {year}년 공시 {loading ? '조회 중…' : data ? '반영됨' : '불러오기'}
            </button>
          )
        })}
      </div>
      {archives.map(({ year, source }) => {
        const state = source.read()
        return (
          (state.error || state.data?.warning) && (
            <Notice
              key={year}
              source={'OpenDART ' + year + '년 공시'}
              state={{ ...state, retry: source.refresh }}
            />
          )
        )
      })}
    </>
  )
}

type ListProps = {
  items: readonly ChartEvent[]
  data?: StockData
  archives?: FilingArchive[]
  through?: number
  jump?: (time: number) => void
  edit?: (m: Memo) => void
  remove?: (m: Memo) => void
}
export function EventList({ items, data, jump, edit, remove, archives = [], through }: ListProps) {
  const dart = live ? data : undefined
  const [limit, setLimit] = useState(80)
  const includeRecent = through == null || tradingDay(through) >= recentFilingStart
  const full = includeRecent && hasMoreFilings(dart?.profile.data?.data)
  const profile = dart?.profile.version === 0 ? dart.profile.load : undefined,
    annual = dart?.financials.version === 0 ? dart.financials.load : undefined
  useEffect(() => {
    profile?.()
    annual?.()
  }, [profile, annual])
  const fetchFilings = full ? dart?.filings.load : undefined
  const fetchQuarters = dart?.financials.data ? dart.quarters.load : undefined
  useEffect(() => {
    fetchFilings?.()
    fetchQuarters?.()
  }, [fetchFilings, fetchQuarters])
  const complete =
    !dart ||
    (dart.profile.data &&
      dart.financials.data &&
      archives.every(({ source }) => source.read().data) &&
      (!full || dart.filings.data) &&
      (!fetchQuarters || dart.quarters.data))
  return (
    <div className="event-list">
      {dart && (
        <>
          <Notice source="OpenDART 공시" state={dart.profile} />
          {full && <Notice source="OpenDART 최근 1년 전체 공시" state={dart.filings} />}
          <Notice source="OpenDART 연간 실적" state={dart.financials} />
          {fetchQuarters && <Notice source="OpenDART 분기 실적" state={dart.quarters} />}
          {!!archives.length && <ArchivePicker archives={archives} />}
        </>
      )}
      {complete && !items.length && (
        <p className="empty-message">이 기간에 해당하는 이벤트가 없어요.</p>
      )}
      {items.slice(0, limit).map(({ kind, time, title, body, memo, receipt }, i) => (
        <details key={memo?.id ?? title + time + i} open={items.length === 1}>
          <summary>
            <b style={{ color: styles[kind].color }}>{kind}</b>
            <small>{day(time)}</small>
            <span>{title}</span>
          </summary>
          <p>{body}</p>
          <div className="row">
            {jump && <button onClick={() => jump(time)}>이 날짜로 이동</button>}
            {receipt && (
              <a href={receiptUrl(receipt)} target="_blank" rel="noopener noreferrer">
                공시 원문 ↗
              </a>
            )}
            {memo && edit && (
              <IconButton
                className="push"
                icon="pen"
                label="노트 수정"
                onClick={() => edit(memo)}
              />
            )}
            {memo && remove && (
              <IconButton icon="trash" label="노트 삭제" onClick={() => remove(memo)} />
            )}
          </div>
        </details>
      ))}
      {items.length > limit && (
        <button className="more-filings" onClick={() => setLimit((v) => v + 80)}>
          이벤트 더 보기 · {items.length - limit}건 남음
        </button>
      )}
    </div>
  )
}

type EventProps = {
  events: Events
  change: (v: Events) => void
  close: () => void
  filter?: boolean
} & ListProps
export function EventDialog({
  events,
  change,
  close,
  items,
  data,
  filter,
  archives,
  through,
  jump,
  edit,
}: EventProps) {
  const { visible } = events
  return (
    <Dialog title={filter ? '이벤트 표시 설정' : '차트 이벤트'} close={close} wide>
      <div className="form-stack">
        {filter && (
          <>
            <div className="row wrap">
              {eventKinds
                .filter((kind) => !live || kind !== '뉴스')
                .map((kind) => {
                  const checked = visible.includes(kind)
                  return (
                    <button
                      key={kind}
                      aria-pressed={checked}
                      onClick={() =>
                        change({
                          ...events,
                          visible: checked ? visible.filter((k) => k !== kind) : [...visible, kind],
                        })
                      }
                    >
                      <b style={{ color: styles[kind].color }}>{styles[kind].symbol}</b>
                      {kind}
                    </button>
                  )
                })}
            </div>
            <div className="row wrap">
              <button onClick={() => change({ ...events, visible: eventKinds })}>전체 표시</button>
              <button onClick={() => change({ ...events, visible: [] })}>전체 숨김</button>
              {events.trades && (
                <button className="push" onClick={() => change({ ...events, trades: null })}>
                  체결 표시 지우기
                </button>
              )}
            </div>
          </>
        )}
        <small>
          {live
            ? '실적과 배당·주식분할 결정 공시는 OpenDART 접수일에 표시해요. 정확한 접수 시각과 효력 발생일은 원문을 확인하세요.'
            : '실적·뉴스·공시는 가상 자료예요.'}{' '}
          매수와 매도는 마지막 구간 백테스트에서 저장한 모의 체결이에요.
        </small>
        <EventList
          items={items}
          data={data}
          archives={archives}
          through={through}
          jump={jump}
          edit={edit}
          remove={(memo) => {
            change({ ...events, memos: events.memos.filter((m) => m.id !== memo.id) })
            close()
          }}
        />
      </div>
    </Dialog>
  )
}

export function MemoDialog({
  memo,
  close,
  save,
}: {
  memo: Memo
  close: () => void
  save: (m: Memo) => void
}) {
  const [text, setText] = useState(memo.text)
  return (
    <Dialog title="리서치 노트" close={close}>
      <form
        className="form-stack"
        onSubmit={(e) => {
          e.preventDefault()
          if (text.trim()) save({ ...memo, text: text.trim() })
        }}
      >
        <b>
          {dateTime(memo.time, memo.interval)}
          {memo.end !== memo.time ? ' – ' + dateTime(memo.end, memo.interval) : ''} ·{' '}
          {memo.interval}봉
        </b>
        <textarea
          required
          autoFocus
          maxLength={2000}
          aria-label="노트 내용"
          rows={6}
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="이 구간에서 관찰한 점을 적어 보세요."
        />
        <div className="form-actions">
          <button type="button" onClick={close}>
            취소
          </button>
          <button type="submit" className="primary" disabled={!text.trim()}>
            노트 저장
          </button>
        </div>
      </form>
    </Dialog>
  )
}
