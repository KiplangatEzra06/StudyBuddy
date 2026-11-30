// Account-scoped offline cache.
//
// IndexedDB is a cache, never the source of truth: every entry is keyed by the
// signed-in account id, cleared when that account signs out or switches, and
// only ever read to keep previously-loaded screens usable without a network.

const DB_NAME = 'studybuddy-cache'
const STORE = 'responses'
const VERSION = 1

let dbPromise: Promise<IDBDatabase> | null = null

function openDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise
  dbPromise = new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB is unavailable.'))
      return
    }
    const request = indexedDB.open(DB_NAME, VERSION)
    request.onupgradeneeded = () => {
      const db = request.result
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE)
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error ?? new Error('IndexedDB failed to open.'))
  })
  return dbPromise
}

export interface CachedResponse<T> {
  value: T
  savedAt: number
}

const keyFor = (sub: string, key: string) => `${sub}::${key}`

export async function cacheGet<T>(sub: string, key: string): Promise<CachedResponse<T> | null> {
  try {
    const db = await openDb()
    return await new Promise<CachedResponse<T> | null>((resolve) => {
      const tx = db.transaction(STORE, 'readonly')
      const request = tx.objectStore(STORE).get(keyFor(sub, key))
      request.onsuccess = () => resolve((request.result as CachedResponse<T> | undefined) ?? null)
      request.onerror = () => resolve(null)
    })
  } catch {
    return null
  }
}

export async function cacheSet(sub: string, key: string, value: unknown): Promise<void> {
  try {
    const db = await openDb()
    await new Promise<void>((resolve) => {
      const tx = db.transaction(STORE, 'readwrite')
      tx.objectStore(STORE).put({ value, savedAt: Date.now() }, keyFor(sub, key))
      tx.oncomplete = () => resolve()
      tx.onerror = () => resolve()
    })
  } catch {
    /* caching is best-effort */
  }
}

/** Removes every cached response for one account (logout or account switch). */
export async function cacheClearAccount(sub: string): Promise<void> {
  try {
    const db = await openDb()
    await new Promise<void>((resolve) => {
      const tx = db.transaction(STORE, 'readwrite')
      const store = tx.objectStore(STORE)
      const cursor = store.openCursor()
      cursor.onsuccess = () => {
        const position = cursor.result
        if (!position) return
        if (String(position.key).startsWith(`${sub}::`)) store.delete(position.key)
        position.continue()
      }
      tx.oncomplete = () => resolve()
      tx.onerror = () => resolve()
    })
  } catch {
    /* ignore */
  }
}

export async function cacheClearAll(): Promise<void> {
  try {
    const db = await openDb()
    await new Promise<void>((resolve) => {
      const tx = db.transaction(STORE, 'readwrite')
      tx.objectStore(STORE).clear()
      tx.oncomplete = () => resolve()
      tx.onerror = () => resolve()
    })
  } catch {
    /* ignore */
  }
}
