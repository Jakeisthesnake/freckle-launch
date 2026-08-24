import type { ReportQueue } from './queue'
import { serializeReport } from './report'
import type { DeviceReport } from './types'

export type DeliveryState = 'sent' | 'queued' | 'failed'

export interface DeliveryResult {
  reportId: string
  state: DeliveryState
  /** Server-reported path on success. This is what the user pastes into
   *  `bin/launch-fix`, so it is surfaced in the UI, not just logged. */
  path?: string
  reason?: string
}

export interface FlushResult {
  sent: number
  failed: number
}

export interface TransportOptions {
  endpoint: string
  queue: ReportQueue
  fetchImpl?: typeof fetch
  /** Background flush interval. 0 disables the timer (used by tests). */
  autoFlushMs?: number
  onDelivery?(result: DeliveryResult): void
}

const DEFAULT_AUTO_FLUSH_MS = 30_000

interface ServerOk { ok: true; path: string }
interface ServerErr { ok: false; error: string }

/**
 * Delivers reports to the dev server, queueing anything it cannot deliver.
 *
 * Retry policy is deliberately split by status class:
 *   network error / 5xx -> queue and retry. The server may come back.
 *   4xx                 -> fail permanently. The payload is wrong and retrying
 *                          it is a hot loop against a server that will never
 *                          accept it. The user gets the reason plus Export.
 */
export class Transport {
  private readonly endpoint: string
  private readonly queue: ReportQueue
  private readonly fetchImpl: typeof fetch
  private readonly autoFlushMs: number
  private readonly onDelivery: ((r: DeliveryResult) => void) | undefined

  /** Single-flight guard. The `online` event and the interval timer can fire
   *  together; without this both drain the queue and every report POSTs twice. */
  private inFlight: Promise<FlushResult> | null = null
  private timer: ReturnType<typeof setInterval> | undefined
  private installed = false
  private pending = new Set<Promise<unknown>>()

  private readonly onOnline = () => { this.track(this.flush()) }
  private readonly onVisible = () => {
    if (document.visibilityState === 'visible') this.track(this.flush())
  }

  constructor(options: TransportOptions) {
    this.endpoint = options.endpoint
    this.queue = options.queue
    this.fetchImpl = options.fetchImpl ?? globalThis.fetch.bind(globalThis)
    this.autoFlushMs = options.autoFlushMs ?? DEFAULT_AUTO_FLUSH_MS
    this.onDelivery = options.onDelivery
  }

  private track(p: Promise<unknown>): void {
    this.pending.add(p)
    void p.finally(() => this.pending.delete(p))
  }

  /** Await any flush kicked off by an event handler. Test seam. */
  async idle(): Promise<void> {
    while (this.pending.size > 0) {
      await Promise.allSettled([...this.pending])
    }
    if (this.inFlight) await this.inFlight
  }

  install(): void {
    if (this.installed) return
    this.installed = true
    globalThis.addEventListener('online', this.onOnline)
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', this.onVisible)
    }
    if (this.autoFlushMs > 0) {
      this.timer = setInterval(() => { this.track(this.flush()) }, this.autoFlushMs)
    }
  }

  uninstall(): void {
    if (!this.installed) return
    this.installed = false
    globalThis.removeEventListener('online', this.onOnline)
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', this.onVisible)
    }
    if (this.timer !== undefined) clearInterval(this.timer)
  }

  /** POST once. Never throws; the outcome is the return value. */
  private async post(report: DeviceReport): Promise<DeliveryResult> {
    try {
      const response = await this.fetchImpl(this.endpoint, {
        method: 'POST',
        // Explicit JSON content type. It also forces a CORS preflight for any
        // cross-origin caller, which the server then refuses.
        headers: { 'content-type': 'application/json' },
        body: serializeReport(report),
      })

      if (response.ok) {
        const body = (await response.json().catch(() => null)) as ServerOk | null
        return { reportId: report.reportId, state: 'sent', path: body?.path ?? '(unknown path)' }
      }

      const text = await response.text().catch(() => '')
      let reason = `HTTP ${response.status}`
      try {
        const parsed = JSON.parse(text) as ServerErr
        if (parsed?.error) reason = `HTTP ${response.status}: ${parsed.error}`
      } catch {
        if (text) reason = `HTTP ${response.status}: ${text.slice(0, 200)}`
      }

      // 4xx is a permanent rejection; 5xx might recover.
      const permanent = response.status >= 400 && response.status < 500
      return { reportId: report.reportId, state: permanent ? 'failed' : 'queued', reason }
    } catch (e) {
      return {
        reportId: report.reportId,
        state: 'queued',
        reason: e instanceof Error ? e.message : String(e),
      }
    }
  }

  /**
   * Try to deliver now; queue it if that fails for a retryable reason.
   * The returned state is what the UI shows, so a failed POST is never
   * displayed as a success.
   */
  async send(report: DeviceReport): Promise<DeliveryResult> {
    const result = await this.post(report)
    if (result.state === 'queued') {
      await this.queue.enqueue(report)
    }
    this.onDelivery?.(result)
    return result
  }

  /** Drain the queue. Single-flight: concurrent callers share one pass. */
  flush(): Promise<FlushResult> {
    if (this.inFlight) return this.inFlight
    const run = this.drain().finally(() => { this.inFlight = null })
    this.inFlight = run
    return run
  }

  private async drain(): Promise<FlushResult> {
    const entries = await this.queue.all()
    let sent = 0
    let failed = 0
    const dropped = await this.queue.droppedCount()

    for (const entry of entries) {
      // Stamp the delivery history onto the payload itself, so the log records
      // that it arrived late and how hard it had to try.
      const report: DeviceReport = {
        ...entry.report,
        transport: {
          queuedAt: entry.queuedAt,
          flushAttempts: entry.attempts + 1,
          wasOffline: true,
          reportsDropped: dropped,
        },
      }
      const result = await this.post(report)
      if (result.state === 'sent') {
        await this.queue.remove(entry.reportId)
        sent += 1
      } else {
        await this.queue.markAttempt(entry.reportId, result.reason ?? null)
        if (result.state === 'failed') {
          // Permanently rejected: stop retrying it forever.
          await this.queue.remove(entry.reportId)
        }
        failed += 1
      }
      this.onDelivery?.(result)
    }

    return { sent, failed }
  }
}
