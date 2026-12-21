import { useEffect, useState, type ReactNode } from 'react'
import { api, message, type Catalog, type Status } from './api.ts'
import { installCatalog } from './catalog.ts'
import { currentPeriod, setPeriod } from './data.ts'
import { day } from './format.ts'
import './connection.css'

const refresh = () => api<void>('sync', { method: 'POST' })

export function Connection({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false)
  const [error, fail] = useState('')
  const [attempt, retry] = useState(0)
  useEffect(() => {
    const controller = new AbortController()
    let timer: number
    async function load() {
      try {
        const { listings, status } = await api<Catalog>('market', { signal: controller.signal })
        if (controller.signal.aborted) return
        const { oldest, latest, sync } = status
        if (oldest === null || latest === null || !listings.length) {
          if (!sync.running)
            throw Error(sync.error || '저장된 거래일이 없어요. KRX 이용 승인을 확인하세요.')
          timer = window.setTimeout(load, 1500)
          return
        }
        installCatalog(listings)
        setPeriod({ oldest, latest })
        setReady(true)
      } catch (e) {
        if (!controller.signal.aborted) fail(message(e))
      }
    }
    void load()
    return () => {
      controller.abort()
      clearTimeout(timer)
    }
  }, [attempt])
  if (ready) return children
  return (
    <main className="connecting">
      <img src="/stockdeck.svg" width="44" height="44" alt="" />
      <h1>StockDeck</h1>
      {error ? (
        <>
          <p role="alert">{error}</p>
          <div className="row">
            <button
              className="primary"
              onClick={async () => {
                fail('')
                await refresh().catch(() => undefined)
                retry((v) => v + 1)
              }}
            >
              다시 연결
            </button>
            <a href="?demo=1">예시 데이터로 열기</a>
          </div>
        </>
      ) : (
        <p role="status">KRX 최근 거래일을 확인하고 있어요…</p>
      )}
    </main>
  )
}

export function MarketStatus() {
  const [status, setStatus] = useState<Status>()
  const [error, fail] = useState('')
  const [attempt, retry] = useState(0)
  const { oldest, latest } = currentPeriod()
  useEffect(() => {
    let active = true
    let timer: number
    async function poll() {
      try {
        const value = await api<Status>('status')
        if (!active) return
        fail('')
        setStatus(value)
        if (value.sync.running) timer = window.setTimeout(poll, 3000)
      } catch (e) {
        if (active) fail(message(e))
      }
    }
    void poll()
    return () => {
      active = false
      clearTimeout(timer)
    }
  }, [attempt])
  const sync = status?.sync
  const warning = error || sync?.error
  const changed =
    status?.oldest !== null &&
    status?.oldest !== undefined &&
    (status.oldest < oldest || status.latest !== latest)
  const hint =
    warning ||
    (status?.dartConfigured === false ? 'OpenDART 인증키 미설정' : 'KRX 일별매매정보 · 비수정 종가')
  return (
    <>
      <span className={warning ? 'status-dot offline' : 'status-dot'} title={hint} />
      <span title={hint}>KRX 일봉 · {day(latest)} 기준</span>
      {warning && (
        <span className="status-error" title={warning}>
          {warning}
        </span>
      )}
      {sync?.running && (
        <span>
          과거 시세 수집 {sync.completed}/{sync.total}
        </span>
      )}
      {changed && (
        <button className="status-link" onClick={() => location.reload()}>
          {status.sessions}거래일 반영
        </button>
      )}
      {!sync?.running && (
        <button
          className="status-link"
          onClick={async () => {
            try {
              await refresh()
              retry((v) => v + 1)
            } catch (e) {
              fail(message(e))
            }
          }}
        >
          시세 갱신
        </button>
      )}
    </>
  )
}
