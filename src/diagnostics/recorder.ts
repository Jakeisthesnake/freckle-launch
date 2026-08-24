import type { LogEvent, LogLevel } from './types'
import { MAX_MESSAGE, MAX_STACK, sanitizeText } from './sanitize'

export interface RecorderOptions {
  /** Ring buffer size. Oldest events are dropped once it wraps; the drop count
   *  is reported so a truncated log announces itself. */
  capacity?: number
  /** Notified after each successful record. Used by the transport to decide
   *  whether an error batch is worth sending. */
  onRecord?(event: LogEvent): void
}

export interface RecordInput {
  level: LogLevel
  type: string
  message: string
  data?: Record<string, unknown>
  stack?: string
}

const DEFAULT_CAPACITY = 500

/**
 * Bounded, in-memory event log.
 *
 * Two properties matter more than they look:
 *
 * 1. `seq` keeps counting past dropped events, so a gap between `seq` values is
 *    visible evidence that the buffer wrapped rather than silent truncation.
 * 2. `record()` is re-entrancy guarded. Without it the console hook creates a
 *    loop: transport fails -> console.error -> recorder captures -> transport
 *    retries -> fails -> console.error -> ...
 */
export class Recorder {
  private readonly capacity: number
  private readonly onRecord: ((event: LogEvent) => void) | undefined
  private buffer: LogEvent[] = []
  private seq = 0
  private dropped = 0
  private errors = 0
  private recording = false
  private installed = false

  private readonly onError = (e: Event) => {
    const ev = e as ErrorEvent
    this.record({
      level: 'error',
      type: 'onerror',
      message: ev.message || String(ev.error ?? 'unknown error'),
      ...(ev.error instanceof Error && ev.error.stack ? { stack: ev.error.stack } : {}),
      data: {
        ...(ev.filename ? { filename: ev.filename } : {}),
        ...(ev.lineno ? { lineno: ev.lineno } : {}),
        ...(ev.colno ? { colno: ev.colno } : {}),
      },
    })
  }

  private readonly onRejection = (e: Event) => {
    const reason = (e as PromiseRejectionEvent).reason
    this.record({
      level: 'error',
      type: 'unhandledrejection',
      message: reason instanceof Error ? reason.message : String(reason),
      ...(reason instanceof Error && reason.stack ? { stack: reason.stack } : {}),
    })
  }

  constructor(options: RecorderOptions = {}) {
    this.capacity = options.capacity ?? DEFAULT_CAPACITY
    this.onRecord = options.onRecord
  }

  /** Attach global error handlers. Idempotent. */
  install(): void {
    if (this.installed) return
    this.installed = true
    globalThis.addEventListener('error', this.onError)
    globalThis.addEventListener('unhandledrejection', this.onRejection)
  }

  uninstall(): void {
    if (!this.installed) return
    this.installed = false
    globalThis.removeEventListener('error', this.onError)
    globalThis.removeEventListener('unhandledrejection', this.onRejection)
  }

  record(input: RecordInput): void {
    // Re-entrancy guard. See the class doc: this is the console.error loop.
    if (this.recording) return
    this.recording = true
    try {
      this.seq += 1
      const event: LogEvent = {
        seq: this.seq,
        at: new Date().toISOString(),
        level: input.level,
        type: input.type,
        message: sanitizeText(input.message, MAX_MESSAGE),
        ...(input.data && Object.keys(input.data).length ? { data: input.data } : {}),
        ...(input.stack ? { stack: sanitizeText(input.stack, MAX_STACK) } : {}),
      }
      if (input.level === 'error') this.errors += 1
      this.buffer.push(event)
      while (this.buffer.length > this.capacity) {
        this.buffer.shift()
        this.dropped += 1
      }
      this.onRecord?.(event)
    } finally {
      this.recording = false
    }
  }

  snapshot(): LogEvent[] {
    return this.buffer.map((e) => ({ ...e }))
  }

  droppedCount(): number {
    return this.dropped
  }

  errorCount(): number {
    return this.errors
  }

  clear(): void {
    this.buffer = []
    this.dropped = 0
    this.errors = 0
    this.seq = 0
  }
}
