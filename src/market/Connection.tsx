import { QualityPanel } from './QualityPanel.tsx'
import { PortalCheck } from './PortalCheck.tsx'
import { Coverage } from './Coverage.tsx'
import { Button, Select, FormStack, FormActions, Dialog } from '@/ui'
import { useEffect, useState, type ReactNode } from 'react'
import { api, message, type Catalog, type Status } from './api.ts'
import { installCatalog } from './catalog.ts'
import { useResource } from './useData.ts'
import { tradingDay, minuteMs } from './series.ts'
import { currentPeriod, initializeMarket, calendar, hasToss, today } from './data.ts'
import { day, clock } from './format.ts'
import './connection.css'

function progressDate(sync: Status['sync']) {
  return sync.date == null ? '' : day(sync.date) + ' · '
}
const refresh = () => api<void>('sync', { method: 'POST' })

export function Connection({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false)
  const [waiting, setWaiting] = useState<Status>()
  const [error, setError] = useState('')
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    const controller = new AbortController()
    let timer: number
    async function load() {
      try {
        const { listings, archive, status } = await api<Catalog>('market', {
          signal: controller.signal,
        })
        if (controller.signal.aborted) return
        const { oldest, latest, sync } = status
        if (oldest === null || latest === null || !listings.length) {
          setWaiting(status)
          if (!sync.running) {
            if (sync.error) throw Error(progressDate(sync) + sync.error)
            if (sync.stopped) throw Error('시세 수집을 중지했어요. 다시 연결하면 수집을 재개해요.')
            throw Error('표시할 종목이 없어요. 공공데이터포털 활용 승인과 수집 기간을 확인하세요.')
          }
          timer = window.setTimeout(load, 1500)
          return
        }
        installCatalog(listings, archive)
        initializeMarket({ period: { oldest, latest }, hasToss: status.tossConfigured })
        setReady(true)
      } catch (e) {
        if (!controller.signal.aborted) setError(message(e))
      }
    }
    void load()
    return () => {
      controller.abort()
      clearTimeout(timer)
    }
  }, [attempt])
  if (ready) return children
  const sync = waiting?.sync
  return (
    <main className="connecting">
      <img src="/stockdeck.svg" width="44" height="44" alt="" />
      <h1>StockDeck</h1>
      {error ? (
        <p role="alert">{error}</p>
      ) : (
        <p role="status">
          {sync?.stopped
            ? 'KRX 시세 수집을 중지하고 있어요…'
            : sync?.total
              ? progressDate(sync) +
                'KRX 수집 대상 날짜 ' +
                sync.completed +
                '/' +
                sync.total +
                ' 확인'
              : 'KRX 수집 대상 날짜를 준비하고 있어요…'}
        </p>
      )}
      {waiting && sync && sync.total > 0 && (
        <>
          <progress
            className="sync-progress"
            aria-label="수집 대상 날짜 확인"
            aria-valuetext={sync.total + '일 중 ' + sync.completed + '일 확인'}
            max={sync.total}
            value={sync.completed}
          />
          <small>
            저장된 거래일 {waiting.sessions}일
            {!error && !sync.stopped && ' · 첫 종목이 준비되면 자동으로 열려요.'}
          </small>
        </>
      )}
      <div className="row">
        {error && (
          <Button
            variant="primary"
            onClick={() => {
              setError('')
              setWaiting(undefined)
              void refresh()
                .catch(() => undefined)
                .then(() => setAttempt((v) => v + 1))
            }}
          >
            다시 연결
          </Button>
        )}
        <a href="?demo=1">예시 데이터로 열기</a>
      </div>
    </main>
  )
}

function SyncStatus({ warning, sync }: { warning?: string | null; sync?: Status['sync'] }) {
  return (
    <>
      {' '}
      {warning && (
        <div role="alert" className="status-error">
          {warning}
          {sync?.error && sync.total > 0 && (
            <div>
              대상 {sync.total}일 중 {sync.completed}일 확인 · 시세 갱신을 누르면 저장된 거래일을
              건너뛰고 다시 시도해요.
            </div>
          )}
        </div>
      )}
      {!warning && sync && (
        <>
          <div className="field" role="status">
            <span>
              {sync.running
                ? sync.stopped
                  ? '중지 중…'
                  : progressDate(sync) + '수집 중'
                : sync.stopped
                  ? '수집을 중지했어요'
                  : sync.total
                    ? '수집 완료'
                    : '추가로 확인할 날짜가 없어요'}
            </span>
            <small>
              최근 {sync.days}일 · {sync.completed}/{sync.total}일 확인
            </small>
          </div>
          {sync.running && (
            <progress className="sync-progress" max={sync.total || 1} value={sync.completed} />
          )}
        </>
      )}
    </>
  )
}

export function MarketStatus() {
  const [status, setStatus] = useState<Status>()
  const [error, setError] = useState('')
  const [attempt, setAttempt] = useState(0)
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [days, setDays] = useState(0)
  const { oldest, latest } = currentPeriod()
  const sessions = useResource(calendar, hasToss)
  const [todayChanged, setTodayChanged] = useState(false)
  useEffect(() => {
    const check = () => setTodayChanged(tradingDay(Date.now()) !== today)
    const timer = window.setInterval(check, minuteMs)
    document.addEventListener('visibilitychange', check)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', check)
    }
  }, [])
  useEffect(() => {
    let active = true
    let timer: number
    async function poll() {
      try {
        const value = await api<Status>('status')
        if (!active) return
        setError('')
        setStatus(value)
        if (value.sync.running) timer = window.setTimeout(poll, 3000)
      } catch (e) {
        if (active) setError(message(e))
      }
    }
    void poll()
    return () => {
      active = false
      clearTimeout(timer)
    }
  }, [attempt])
  const sync = status?.sync
  const warning = error || (sync?.error && progressDate(sync) + sync.error)
  const changed = status?.oldest != null && (status.oldest < oldest || status.latest !== latest)
  const hint =
    warning ||
    (status?.dartConfigured === false
      ? 'OpenDART 인증키 미설정'
      : '금융위원회 주식시세정보 · KRX 비수정 종가')
  async function syncRequest(path: string) {
    setBusy(true)
    try {
      await api<void>(path, { method: 'POST' })
      setAttempt((v) => v + 1)
    } catch (e) {
      setError(message(e))
    } finally {
      setBusy(false)
    }
  }
  const apply = () => location.reload()
  const summary = sync?.running
    ? '수집 중 ' + sync.completed + '/' + sync.total
    : sync?.stopped
      ? '수집 중지'
      : warning
        ? '갱신 실패'
        : '데이터 관리'
  return (
    <>
      <span className={warning ? 'status-dot offline' : 'status-dot online'} title={hint} />
      <span title={hint}>KRX 일봉 · {day(latest)} 기준</span>
      <Button
        className="status-link"
        aria-label="데이터 관리"
        title={hint}
        onClick={() => {
          setOpen(true)
          setAttempt((v) => v + 1)
        }}
      >
        {summary}
      </Button>
      {todayChanged && (
        <Button className="status-link" onClick={apply}>
          새 날짜 반영
        </Button>
      )}
      {changed && !todayChanged && (
        <Button className="status-link" onClick={apply}>
          {status.sessions}거래일 반영
        </Button>
      )}
      {open && (
        <Dialog title="데이터 관리" close={() => setOpen(false)}>
          <FormStack>
            <div className="field">
              적용된 KRX 일봉{' '}
              <b>
                {day(oldest)} – {day(latest)}
              </b>
            </div>
            {!!status?.latest && !!status.oldest && (
              <>
                <div className="field">
                  저장된 KRX 일봉{' '}
                  <b>
                    {day(status.oldest)} – {day(status.latest)}
                  </b>
                </div>
                <div className="field">
                  로컬 데이터베이스{' '}
                  <b>
                    {status.sessions}거래일 · {(status.bytes / 1024 / 1024).toFixed(1)} MB
                  </b>
                </div>
              </>
            )}
            <small>
              공공데이터포털의 금융위원회 주식시세정보를 사용해요. 코스피·코스닥 일봉은 다음 영업일
              오후 1시 이후에 공개돼요.
            </small>
            <hr />
            <Select
              label="조회 기간"
              aria-label="시세 수집 기간"
              disabled={busy || sync?.running}
              value={days}
              onChange={(event) => setDays(Number(event.target.value))}
            >
              <option value={0}>기본 설정</option>
              {[1, 3, 5, 10].map((n) => (
                <option key={n} value={365 * n}>
                  최근 {n}년
                </option>
              ))}
            </Select>
            <small>
              2020년 1월 2일부터 제공되는 자료 중 아직 저장하지 않은 평일을 조회해요. 기간을 줄여도
              기존 자료는 유지돼요.
            </small>
            <SyncStatus warning={warning} sync={sync} />
            <FormActions>
              {sync?.running ? (
                <Button
                  disabled={busy || sync.stopped}
                  onClick={() => void syncRequest('sync/stop')}
                >
                  수집 중지
                </Button>
              ) : (
                <Button
                  variant={changed ? 'ghost' : 'primary'}
                  disabled={busy}
                  onClick={() => void syncRequest(days ? 'sync?days=' + days : 'sync')}
                >
                  시세 갱신
                </Button>
              )}
              {todayChanged && (
                <Button className="status-link" onClick={apply}>
                  새 날짜 반영
                </Button>
              )}
              {changed && !todayChanged && (
                <Button variant="primary" onClick={apply}>
                  {status.sessions}거래일 반영
                </Button>
              )}
            </FormActions>
            {sync && <Coverage key={String(sync.running)} running={sync.running} />}
            <QualityPanel />
            {status?.latest != null && <PortalCheck key={status.latest} />}
            <hr />
            <div className="field">
              토스증권
              <b>
                {!status
                  ? '확인 중'
                  : status.tossConfigured
                    ? '인증 정보 설정됨'
                    : '인증 정보 미설정'}
              </b>
            </div>
            <small>
              토스 통합 시세에는 NXT 거래가 포함될 수 있어요. 분봉과 통합 일봉은 조회 기간에 오늘이
              포함되면 거래 시간 동안 분 단위로 갱신해요.
            </small>
            {sessions.data && (
              <div className="market-hours">
                <b>{sessions.data.today.date} 통합 시장 거래 일정</b>
                {sessions.data.today.integrated ? (
                  (['preMarket', 'regularMarket', 'afterMarket'] as const).map((key, i) => {
                    const h = sessions.data!.today.integrated?.[key]
                    return (
                      h && (
                        <div className="row" key={key}>
                          {['장전', '정규장', '장후'][i]}
                          <span className="push">
                            {clock(Date.parse(h.startTime))} – {clock(Date.parse(h.endTime))}
                          </span>
                        </div>
                      )
                    )
                  })
                ) : (
                  <p>휴장</p>
                )}
                <small>다음 거래일 {sessions.data.nextBusinessDay.date} · 한국 시간</small>
              </div>
            )}
            {hasToss && sessions.error && (
              <small>
                거래 일정 조회 실패 · 평일 기본 시간으로 갱신해요.{' '}
                <Button onClick={sessions.retry}>다시 시도</Button>
              </small>
            )}
            <div className="field">
              OpenDART{' '}
              <b>
                {!status ? '확인 중' : status.dartConfigured ? '인증키 설정됨' : '인증키 미설정'}
              </b>
            </div>
            <small>
              기업 개요와 최근 공시는 1시간, 과거 연도 공시와 연간·분기 실적은 24시간 동안 저장한
              응답을 사용해요.
            </small>
          </FormStack>
        </Dialog>
      )}
    </>
  )
}
