import type { Check } from '../types'

const DB_NAME = 'freckle-selftest'
const STORE = 'scratch'

export interface IndexedDbDeps {
  /** Writes the value, reads it back, deletes it, and returns what it read. */
  roundTrip?: (value: string) => Promise<unknown>
}

async function defaultRoundTrip(value: string): Promise<unknown> {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1)
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE)
    }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error ?? new Error('indexedDB.open failed'))
  })

  try {
    const wrap = <T>(r: IDBRequest<T>) =>
      new Promise<T>((res, rej) => {
        r.onsuccess = () => res(r.result)
        r.onerror = () => rej(r.error ?? new Error('request failed'))
      })

    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE, 'readwrite')
      tx.oncomplete = () => resolve()
      tx.onerror = () => reject(tx.error ?? new Error('write failed'))
      tx.objectStore(STORE).put(value, 'probe')
    })

    const readTx = db.transaction(STORE, 'readonly')
    const read = await wrap(readTx.objectStore(STORE).get('probe'))

    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE, 'readwrite')
      tx.oncomplete = () => resolve()
      tx.onerror = () => reject(tx.error ?? new Error('delete failed'))
      tx.objectStore(STORE).delete('probe')
    })

    return read
  } finally {
    db.close()
  }
}

/**
 * Proves durable storage works, which is what the offline report queue depends
 * on. Round-trips rather than just writing: Safari in private browsing exposes
 * the API and then fails or silently discards.
 */
export function createIndexedDbCheck(deps: IndexedDbDeps = {}): Check {
  return {
    id: 'indexeddb-roundtrip',
    label: 'IndexedDB read/write round trip',
    feature: 'harness',
    run: async () => {
      const value = `probe-${Date.now()}`
      const roundTrip = deps.roundTrip ?? defaultRoundTrip
      try {
        const read = await roundTrip(value)
        if (read !== value) {
          return {
            status: 'fail',
            detail:
              `IndexedDB returned a value that did not match what was written ` +
              `(wrote ${JSON.stringify(value)}, read ${JSON.stringify(read)}). ` +
              `Queued reports cannot be trusted to survive. Use Export instead.`,
          }
        }
        return { status: 'pass', detail: 'Wrote, read back, and deleted a probe value.' }
      } catch (e) {
        const name = e instanceof Error ? e.name : 'Error'
        const message = e instanceof Error ? e.message : String(e)
        const hint =
          name === 'QuotaExceededError'
            ? ' Fix: free up storage on the device, or use Export to get the report off manually.'
            : name === 'InvalidStateError'
              ? ' This is what Safari Private Browsing does. Fix: use a normal window.'
              : ''
        return {
          status: 'fail',
          detail: `${name}: ${message}. The offline report queue will not work.${hint}`,
        }
      }
    },
  }
}
