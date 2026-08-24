import type { SelfTestRun } from '../selftest/types'
import type { Recorder } from './recorder'
import { collectDeviceInfo } from './device'
import { APP_VERSION, BUILD_ID } from '../build-info'
import { MAX_DETAIL, normalizeNote, sanitizeText } from './sanitize'
import {
  SCHEMA_VERSION,
  type AppInfo,
  type DeviceInfo,
  type DeviceReport,
  type Failure,
  type ReportKind,
  type TransportInfo,
} from './types'

export interface BuildReportInput {
  kind: ReportKind
  note?: string | null
  route: string
  selfTest?: SelfTestRun | null
  recorder: Recorder
  app?: Partial<AppInfo>
  device?: DeviceInfo
  state?: Record<string, unknown>
  transport?: Partial<TransportInfo>
}

/**
 * The triage line. A fix agent reads this first and often needs nothing else,
 * so it leads with what is broken, never with what worked.
 */
export function summarize(selfTest: SelfTestRun | null, errorCount: number): string {
  const errPart =
    errorCount === 0
      ? 'no errors'
      : `${errorCount} uncaught error${errorCount === 1 ? '' : 's'}`

  if (!selfTest) return `no self-test run; ${errPart}`

  const total = selfTest.results.length
  const failed = selfTest.counts.fail
  const testPart =
    failed === 0
      ? `all ${total} self-test checks passed`
      : `${failed} of ${total} self-test checks failed`

  return `${testPart}; ${errPart}`
}

/** Everything wrong, hoisted to the top of the file so triage needs no scanning. */
function collectFailures(selfTest: SelfTestRun | null, recorder: Recorder): Failure[] {
  const failures: Failure[] = []
  for (const r of selfTest?.results ?? []) {
    if (r.status !== 'fail') continue
    failures.push({
      source: 'self-test',
      id: r.id,
      detail: sanitizeText(r.detail ?? r.error?.message ?? 'failed without a detail', MAX_DETAIL),
    })
  }
  for (const e of recorder.snapshot()) {
    if (e.level !== 'error') continue
    failures.push({
      source: 'error',
      id: e.type,
      detail: sanitizeText(e.message, MAX_DETAIL),
    })
  }
  return failures
}

function readSwCacheVersion(): string | null {
  const g = globalThis as { __SW_CACHE_VERSION__?: string }
  return g.__SW_CACHE_VERSION__ ?? null
}

/**
 * Assemble a schema-v1 report.
 *
 * Pure with respect to its inputs apart from `reportId` and `createdAt`, which
 * is what lets the Export button produce bytes identical to what the transport
 * would POST for the same state.
 */
export function buildReport(input: BuildReportInput): DeviceReport {
  const selfTest = input.selfTest ?? null
  const events = input.recorder.snapshot()

  return {
    schemaVersion: SCHEMA_VERSION,
    reportId: newReportId(),
    kind: input.kind,
    createdAt: new Date().toISOString(),
    summary: summarize(selfTest, input.recorder.errorCount()),
    failures: collectFailures(selfTest, input.recorder),
    note: normalizeNote(input.note),
    app: {
      version: APP_VERSION,
      buildId: BUILD_ID,
      swCacheVersion: readSwCacheVersion(),
      route: input.route,
      state: input.state ?? {},
      ...input.app,
    },
    device: input.device ?? collectDeviceInfo(),
    selfTest,
    events,
    eventsDropped: input.recorder.droppedCount(),
    transport: {
      queuedAt: null,
      flushAttempts: 0,
      wasOffline: false,
      reportsDropped: 0,
      ...input.transport,
    },
  }
}

/** UUID v4. `crypto.randomUUID` needs a secure context, which is exactly the
 *  thing that might be missing, so fall back rather than throw. */
export function newReportId(): string {
  const c = globalThis.crypto
  if (c && typeof c.randomUUID === 'function') {
    try {
      return c.randomUUID()
    } catch { /* fall through */ }
  }
  const bytes = new Uint8Array(16)
  if (c && typeof c.getRandomValues === 'function') {
    c.getRandomValues(bytes)
  } else {
    for (let i = 0; i < 16; i += 1) bytes[i] = Math.floor(Math.random() * 256)
  }
  bytes[6] = (bytes[6]! & 0x0f) | 0x40
  bytes[8] = (bytes[8]! & 0x3f) | 0x80
  const hex = [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('')
  return [
    hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16),
    hex.slice(16, 20), hex.slice(20, 32),
  ].join('-')
}

/** The exact bytes the transport POSTs and the Export button downloads. */
export function serializeReport(report: DeviceReport): string {
  return JSON.stringify(report, null, 2)
}
