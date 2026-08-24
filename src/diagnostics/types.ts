import type { SelfTestRun } from '../selftest/types'

export type LogLevel = 'debug' | 'info' | 'warn' | 'error'

export type ReportKind = 'user-report' | 'self-test' | 'error-batch' | 'manual-export'

/** The closed set the server validates against. It is part of the filename, so
 *  it can never be free text. */
export const REPORT_KINDS: readonly ReportKind[] = [
  'user-report', 'self-test', 'error-batch', 'manual-export',
]

export interface LogEvent {
  seq: number
  at: string
  level: LogLevel
  type: string
  message: string
  data?: Record<string, unknown>
  stack?: string
}

export interface Failure {
  source: 'self-test' | 'error' | 'transport'
  id: string
  detail: string
}

export interface DeviceInfo {
  userAgent: string
  platform: string | null
  osVersion: string | null
  modelHint: string | null
  screen: { width: number; height: number; dpr: number }
  viewport: { width: number; height: number }
  displayMode: 'standalone' | 'browser'
  secureContext: boolean
  online: boolean
  language: string | null
  timeZone: string | null
  hardwareConcurrency: number | null
  storage: { persisted: boolean | null; usage: number | null; quota: number | null } | null
}

export interface AppInfo {
  version: string
  buildId: string
  swCacheVersion: string | null
  route: string
  state: Record<string, unknown>
}

export interface TransportInfo {
  queuedAt: string | null
  flushAttempts: number
  wasOffline: boolean
  reportsDropped: number
}

/** Schema version 1. Mirrors docs/device-log.schema.json exactly. */
export interface DeviceReport {
  schemaVersion: 1
  reportId: string
  kind: ReportKind
  createdAt: string
  receivedAt?: string
  clockSkewMs?: number
  summary: string
  failures: Failure[]
  note: string | null
  app: AppInfo
  device: DeviceInfo
  selfTest: SelfTestRun | null
  events: LogEvent[]
  eventsDropped: number
  transport: TransportInfo
}

export const SCHEMA_VERSION = 1 as const
