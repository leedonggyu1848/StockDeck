import { findListing } from '../market/catalog.ts'
import { localKey } from '../market/mode.ts'
import { isRecord } from '../validation.ts'
import { restoreChat, type ChatState } from './model.ts'
import { sessionSchema } from './protocol.ts'

type Entry = {
  session: string
  code: string
  name: string
  title: string
  updated: number
  count: number
}
function entry(value: unknown): value is Entry {
  return (
    isRecord(value) &&
    sessionSchema.safeParse(value.session).success &&
    typeof value.code === 'string' &&
    typeof value.name === 'string' &&
    typeof value.title === 'string' &&
    typeof value.updated === 'number' &&
    Math.abs(value.updated) <= 8.64e15 &&
    typeof value.count === 'number'
  )
}

// Read titles without loading every transcript. Both stores change in the same transaction.
async function transaction<T>(
  mode: IDBTransactionMode,
  work: (list: IDBObjectStore, chats: IDBObjectStore) => IDBRequest<T>,
) {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const open = indexedDB.open(localKey('ai.history'), 1)
    open.onupgradeneeded = () => {
      open.result.createObjectStore('list')
      open.result.createObjectStore('chats')
    }
    open.onsuccess = () => resolve(open.result)
    open.onerror = () => reject(open.error)
  })
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(['list', 'chats'], mode)
      tx.onabort = () => reject(tx.error)
      const request = work(tx.objectStore('list'), tx.objectStore('chats'))
      tx.oncomplete = () => resolve(request.result)
    })
  } finally {
    db.close()
  }
}

export async function saveChat({ session, stock, questions, model, chartIds }: ChatState) {
  if (!session || !questions.length) return
  const summary: Entry = {
    session,
    code: stock.code,
    name: stock.name,
    title: questions[0]!.text.slice(0, 110),
    updated: Date.now(),
    count: questions.length,
  }
  const items = questions.map((q) => ({ ...q, stock: q.stock.code }))
  await transaction('readwrite', (list, chats) => {
    list.put(summary, session)
    return chats.put(
      { draft: '', session, stock: stock.code, questions: items, model, chartIds },
      session,
    )
  })
}

export async function historyList() {
  const entries: unknown[] = await transaction('readonly', (list) => list.getAll())
  return entries.filter(entry).sort((a, b) => b.updated - a.updated)
}
export async function loadChat(session: string) {
  const value: unknown = await transaction('readonly', (_, chats) => chats.get(session))
  if (!isRecord(value) || value.session !== session) return null
  const stock = findListing(value.stock)
  return stock ? restoreChat(value, stock) : null
}
export async function removeChat(session: string) {
  await transaction('readwrite', (list, chats) => {
    list.delete(session)
    return chats.delete(session)
  })
}
