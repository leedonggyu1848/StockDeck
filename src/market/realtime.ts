import { isRecord } from '../validation.ts'
import { useSyncExternalStore } from 'react'
import { api, message } from './api.ts'
import { day, clock } from './format.ts'

type Stamp = { timestamp: string | null }
type Price = Stamp & { lastPrice: string }
export type Level = { price: string; volume: string }
type Book = Stamp & { asks: Level[]; bids: Level[] }
type Tick = { kind: 'trade'; code: string; timestamp: string; price: string }
type Update =
  | Tick
  | { kind: 'book'; code: string; book: Book }
  | { kind: 'state'; subscribed: string[] }
  | { kind: 'retry' }
type Status = 'pending' | 'ready' | 'unavailable' | 'retry'
type Snapshot<T> = { data?: T; state: Status; error?: string }

function isLevel(value: unknown): value is Level {
  return isRecord(value) && typeof value.price === 'string' && typeof value.volume === 'string'
}

export function readUpdate(raw: string): Update {
  let value: unknown
  try {
    value = JSON.parse(raw)
  } catch {
    return { kind: 'retry' }
  }
  if (!isRecord(value)) return { kind: 'retry' }
  const { kind, code, book, price, timestamp, subscribed } = value
  if (
    kind === 'state' &&
    Array.isArray(subscribed) &&
    subscribed.every((key: unknown) => typeof key === 'string')
  )
    return { kind, subscribed }
  if (typeof code !== 'string') return { kind: 'retry' }
  if (kind === 'trade' && typeof price === 'string' && typeof timestamp === 'string')
    return { kind, code, price, timestamp }
  if (
    kind === 'book' &&
    isRecord(book) &&
    (typeof book.timestamp === 'string' || book.timestamp === null) &&
    Array.isArray(book.asks) &&
    book.asks.every(isLevel) &&
    Array.isArray(book.bids) &&
    book.bids.every(isLevel)
  )
    return { kind, code, book: { timestamp: book.timestamp, asks: book.asks, bids: book.bids } }
  return { kind: 'retry' }
}

export function quotedAt(timestamp: string | null) {
  const instant = timestamp ? Date.parse(timestamp) : Number.NaN
  return Number.isFinite(instant)
    ? day(instant).slice(5) + ' ' + clock(instant)
    : '기준 시각 미제공'
}

function channel<T extends Stamp>(key: string, path: string) {
  let snapshot: Snapshot<T> = { state: 'pending' }
  const listeners = new Set<() => void>()
  let fetching = false
  let pending = false
  function change(next: Snapshot<T>) {
    snapshot = next
    if (pending) return
    pending = true
    // 활발한 종목도 전체 작업창 렌더링을 체결 수만큼 반복하지 않는다.
    window.setTimeout(() => {
      pending = false
      listeners.forEach((f) => f())
    }, 100)
  }
  function accept(data: T) {
    const last = snapshot.data?.timestamp
    if (last && (!data.timestamp || Date.parse(last) > Date.parse(data.timestamp))) return
    change({ data, state: snapshot.state })
  }
  async function reload() {
    if (fetching) return
    fetching = true
    try {
      accept(await api<T>(path))
    } catch (error) {
      change({ ...snapshot, error: message(error) })
    } finally {
      fetching = false
    }
  }
  function status(state: Status) {
    const refresh = state === 'ready' && snapshot.state === 'retry'
    change({ ...snapshot, state })
    if (refresh) void reload()
  }
  return {
    key,
    status,
    accept,
    reload,
    read: () => snapshot,
    subscribe: (notify: () => void) => {
      listeners.add(notify)
      if (listeners.size === 1) {
        active.set(key, { status, reload })
        void reload()
        schedule()
      }
      return () => {
        listeners.delete(notify)
        if (!listeners.size) {
          active.delete(key)
          snapshot = { state: 'pending' }
          schedule()
        }
      }
    },
  }
}

const active = new Map<string, { status: (s: Status) => void; reload: () => Promise<void> }>()
const trades = new Map<string, ReturnType<typeof channel<Price>>>()
const books = new Map<string, ReturnType<typeof channel<Book>>>()
let timer = 0
let stream: EventSource | undefined
let polling = 0
const unavailable = new Set<string>()

function schedule() {
  clearTimeout(timer)
  timer = window.setTimeout(connect, 120)
}

function fallback() {
  if (!polling)
    polling = window.setInterval(() => {
      if (!document.hidden)
        active.forEach((feed, key) => {
          if (unavailable.has(key)) void feed.reload()
        })
    }, 15000)
}

function connect() {
  stream?.close()
  clearInterval(polling)
  polling = 0
  const trade: string[] = [],
    book: string[] = []
  for (const key of active.keys()) {
    const kind = key.startsWith('trade:') ? trade : book
    kind.push(key.slice(-6))
  }
  if (!active.size) return
  const params = new URLSearchParams({ trade: trade.join(','), book: book.join(',') })
  const source = new EventSource('/api/v1/stream?' + params)
  stream = source
  const lost = () => {
    active.forEach((feed, key) => {
      unavailable.add(key)
      feed.status('retry')
    })
    fallback()
    if (source.readyState === EventSource.CLOSED) {
      clearTimeout(timer)
      timer = window.setTimeout(connect, 15000)
    }
  }
  source.onerror = lost
  source.onmessage = (event: MessageEvent<string>) => {
    const update = readUpdate(event.data)
    if (update.kind === 'trade') {
      trades.get(update.code)?.accept({ timestamp: update.timestamp, lastPrice: update.price })
    } else if (update.kind === 'book') {
      books.get(update.code)?.accept(update.book)
    } else if (update.kind === 'state') {
      unavailable.clear()
      const confirmed = new Set(update.subscribed)
      clearInterval(polling)
      polling = 0
      active.forEach((feed, key) => {
        feed.status(confirmed.has(key) ? 'ready' : 'unavailable')
        if (!confirmed.has(key)) {
          unavailable.add(key)
          fallback()
        }
      })
    } else lost()
  }
}

export function usePrice(code: string) {
  let feed = trades.get(code)
  if (!feed) {
    feed = channel<Price>('trade:kr:' + code, 'stocks/' + code + '/price')
    trades.set(code, feed)
  }
  const value = useSyncExternalStore(feed.subscribe, feed.read)
  return { ...value, retry: feed.reload }
}
export function useBook(code: string) {
  let feed = books.get(code)
  if (!feed) {
    feed = channel<Book>('orderbook:kr:' + code, 'stocks/' + code + '/orderbook')
    books.set(code, feed)
  }
  const value = useSyncExternalStore(feed.subscribe, feed.read)
  return { ...value, retry: feed.reload }
}
