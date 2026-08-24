import { Recorder } from '../diagnostics/recorder'
import { ReportQueue } from '../diagnostics/queue'
import { Transport, type DeliveryResult } from '../diagnostics/transport'
import { buildReport, serializeReport } from '../diagnostics/report'
import { collectDeviceInfo, readStorageInfo, requestPersistentStorage } from '../diagnostics/device'
import type { DeviceReport, ReportKind } from '../diagnostics/types'
import type { SelfTestRun } from '../selftest/types'

export const ENDPOINT = '/api/device-logs'

/** Recent deliveries, newest first. Drives the Diagnostics list so a failed
 *  POST is visible rather than silently swallowed. */
export interface DeliveryRecord extends DeliveryResult {
  at: string
  summary: string
}

type Listener = () => void

/**
 * The one long-lived object the UI talks to.
 *
 * A singleton on purpose: the recorder must be installed before React mounts
 * (so a crash during the first render is still captured), and the queue must
 * outlive any screen.
 */
class Harness {
  readonly recorder = new Recorder({ capacity: 500 })
  readonly queue = new ReportQueue()
  readonly transport: Transport

  private lastRun: SelfTestRun | null = null
  private deliveries: DeliveryRecord[] = []
  private queuedCount = 0
  private listeners = new Set<Listener>()

  constructor() {
    this.transport = new Transport({
      endpoint: ENDPOINT,
      queue: this.queue,
      onDelivery: (result) => { void this.onDelivery(result) },
    })
  }

  async start(): Promise<void> {
    this.recorder.install()
    this.transport.install()
    // Best effort. iOS may refuse, and Export is the documented fallback.
    await requestPersistentStorage()
    await this.refreshQueueCount()
    void this.transport.flush()
  }

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  private emit(): void {
    for (const l of this.listeners) l()
  }

  private async onDelivery(result: DeliveryResult): Promise<void> {
    const existing = this.deliveries.find((d) => d.reportId === result.reportId)
    if (existing) {
      Object.assign(existing, result)
    } else {
      this.deliveries.unshift({
        ...result,
        at: new Date().toISOString(),
        summary: '',
      })
      this.deliveries = this.deliveries.slice(0, 25)
    }
    await this.refreshQueueCount()
    this.emit()
  }

  private async refreshQueueCount(): Promise<void> {
    try {
      this.queuedCount = await this.queue.size()
    } catch {
      this.queuedCount = 0
    }
  }

  getDeliveries(): readonly DeliveryRecord[] { return this.deliveries }
  getQueuedCount(): number { return this.queuedCount }
  getLastRun(): SelfTestRun | null { return this.lastRun }

  setLastRun(run: SelfTestRun): void {
    this.lastRun = run
    this.recorder.record({
      level: run.counts.fail > 0 ? 'warn' : 'info',
      type: 'selftest',
      message: `self-test finished: ${run.counts.pass} pass, ${run.counts.fail} fail, ${run.counts.skip} skip`,
      data: { durationMs: run.durationMs },
    })
    this.emit()
  }

  /** Assemble a report from current state. Async only because storage
   *  information is. */
  async compose(kind: ReportKind, note: string | null, route: string): Promise<DeviceReport> {
    const device = collectDeviceInfo()
    device.storage = await readStorageInfo()
    const report = buildReport({
      kind,
      note,
      route,
      selfTest: this.lastRun,
      recorder: this.recorder,
      device,
      state: {
        queuedReports: this.queuedCount,
        deliveries: this.deliveries.length,
      },
    })
    const summary = report.summary
    // Remember the summary against the delivery record for the Diagnostics list.
    queueMicrotask(() => {
      const rec = this.deliveries.find((d) => d.reportId === report.reportId)
      if (rec) rec.summary = summary
    })
    return report
  }

  async sendReport(kind: ReportKind, note: string | null, route: string): Promise<DeliveryResult> {
    const report = await this.compose(kind, note, route)
    const result = await this.transport.send(report)
    const rec = this.deliveries.find((d) => d.reportId === report.reportId)
    if (rec) rec.summary = report.summary
    this.emit()
    return result
  }

  /**
   * Produce the exact bytes the transport would POST. The Export button and the
   * network path share `serializeReport` so the fallback file is never a
   * different shape from what the server would have received.
   */
  async exportReport(note: string | null, route: string): Promise<{ filename: string; body: string }> {
    const report = await this.compose('manual-export', note, route)
    return {
      filename: `${report.createdAt.replace(/:/g, '-')}-manual-export-${report.reportId}.json`,
      body: serializeReport(report),
    }
  }
}

export const harness = new Harness()
