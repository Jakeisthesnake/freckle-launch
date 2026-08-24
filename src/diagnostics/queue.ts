import type { DeviceReport } from './types'

export interface QueueEntry {
  reportId: string
  report: DeviceReport
  queuedAt: string
  attempts: number
  lastError: string | null
}

export interface ReportQueueOptions {
  dbName?: string
  /** Bounded so a long offline stretch cannot grow without limit. Oldest first. */
  capacity?: number
}

const STORE = 'reports'
const META = 'meta'
const DEFAULT_CAPACITY = 50

/**
 * Durable outbox for reports that could not be delivered.
 *
 * IndexedDB rather than localStorage because reports carry stack traces and
 * self-test payloads, and localStorage's ~5MB string budget is shared with
 * everything else. iOS may still evict this: see `readStorageInfo` in device.ts
 * and the Export button, which is the guaranteed path out.
 */
export class ReportQueue {
  private readonly dbName: string
  private readonly capacity: number
  private dbPromise: Promise<IDBDatabase> | null = null

  constructor(options: ReportQueueOptions = {}) {
    this.dbName = options.dbName ?? 'freckle-diagnostics'
    this.capacity = options.capacity ?? DEFAULT_CAPACITY
  }

  private open(): Promise<IDBDatabase> {
    if (this.dbPromise) return this.dbPromise
    this.dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(this.dbName, 1)
      req.onupgradeneeded = () => {
        const db = req.result
        if (!db.objectStoreNames.contains(STORE)) {
          db.createObjectStore(STORE, { keyPath: 'reportId' })
        }
        if (!db.objectStoreNames.contains(META)) {
          db.createObjectStore(META)
        }
      }
      req.onsuccess = () => resolve(req.result)
      req.onerror = () => reject(req.error ?? new Error('indexedDB.open failed'))
    })
    return this.dbPromise
  }

  private async tx<T>(
    stores: string[],
    mode: IDBTransactionMode,
    fn: (tx: IDBTransaction) => Promise<T> | T,
  ): Promise<T> {
    const db = await this.open()
    return new Promise<T>((resolve, reject) => {
      const tx = db.transaction(stores, mode)
      let result: T
      tx.oncomplete = () => resolve(result)
      tx.onerror = () => reject(tx.error ?? new Error('transaction failed'))
      tx.onabort = () => reject(tx.error ?? new Error('transaction aborted'))
      Promise.resolve(fn(tx)).then(
        (r) => { result = r },
        (e) => { try { tx.abort() } catch { /* already done */ } reject(e) },
      )
    })
  }

  private static wrap<T>(req: IDBRequest<T>): Promise<T> {
    return new Promise((resolve, reject) => {
      req.onsuccess = () => resolve(req.result)
      req.onerror = () => reject(req.error ?? new Error('request failed'))
    })
  }

  /** Insert or replace by reportId, then trim to capacity oldest-first. */
  async enqueue(report: DeviceReport): Promise<void> {
    const entry: QueueEntry = {
      reportId: report.reportId,
      report,
      queuedAt: new Date().toISOString(),
      attempts: 0,
      lastError: null,
    }
    await this.tx([STORE, META], 'readwrite', async (tx) => {
      const store = tx.objectStore(STORE)
      await ReportQueue.wrap(store.put(entry))
      const all = await ReportQueue.wrap(store.getAll() as IDBRequest<QueueEntry[]>)
      all.sort((a, b) => a.queuedAt.localeCompare(b.queuedAt))
      const excess = all.length - this.capacity
      if (excess > 0) {
        const meta = tx.objectStore(META)
        const prior = (await ReportQueue.wrap(meta.get('dropped') as IDBRequest<number | undefined>)) ?? 0
        for (const doomed of all.slice(0, excess)) {
          await ReportQueue.wrap(store.delete(doomed.reportId))
        }
        await ReportQueue.wrap(meta.put(prior + excess, 'dropped'))
      }
    })
  }

  async all(): Promise<QueueEntry[]> {
    return this.tx([STORE], 'readonly', async (tx) => {
      const all = await ReportQueue.wrap(
        tx.objectStore(STORE).getAll() as IDBRequest<QueueEntry[]>,
      )
      return all.sort((a, b) => a.queuedAt.localeCompare(b.queuedAt))
    })
  }

  async size(): Promise<number> {
    return this.tx([STORE], 'readonly', (tx) =>
      ReportQueue.wrap(tx.objectStore(STORE).count()),
    )
  }

  async remove(reportId: string): Promise<void> {
    await this.tx([STORE], 'readwrite', (tx) =>
      ReportQueue.wrap(tx.objectStore(STORE).delete(reportId)),
    )
  }

  async markAttempt(reportId: string, error: string | null): Promise<void> {
    await this.tx([STORE], 'readwrite', async (tx) => {
      const store = tx.objectStore(STORE)
      const entry = await ReportQueue.wrap(
        store.get(reportId) as IDBRequest<QueueEntry | undefined>,
      )
      if (!entry) return
      entry.attempts += 1
      entry.lastError = error
      await ReportQueue.wrap(store.put(entry))
    })
  }

  async droppedCount(): Promise<number> {
    return this.tx([META], 'readonly', async (tx) =>
      (await ReportQueue.wrap(
        tx.objectStore(META).get('dropped') as IDBRequest<number | undefined>,
      )) ?? 0,
    )
  }

  async clear(): Promise<void> {
    await this.tx([STORE, META], 'readwrite', async (tx) => {
      await ReportQueue.wrap(tx.objectStore(STORE).clear())
      await ReportQueue.wrap(tx.objectStore(META).clear())
    })
  }
}
