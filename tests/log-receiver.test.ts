import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { mkdtempSync, rmSync, readdirSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { handleReport, MAX_BODY_BYTES } from '../server/log-receiver'
import type { DeviceReport } from '../src/diagnostics/types'

// The production type is a discriminated union; tests poke at both arms.
type AnyBody = { ok: boolean; path: string; error: string }
const b = (r: { body: unknown }) => r.body as AnyBody

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`

function validReport(over: Partial<DeviceReport> = {}): DeviceReport {
  return {
    schemaVersion: 1,
    reportId: uuid(1),
    kind: 'user-report',
    createdAt: '2026-08-24T00:00:00.000Z',
    summary: 'all 8 self-test checks passed; no errors',
    failures: [],
    note: 'the camera screen looked blank',
    app: { version: '0.1.0', buildId: 'abc', swCacheVersion: 'freckle-shell-abc', route: '#/', state: {} },
    device: {
      userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5_1 like Mac OS X)',
      platform: 'iPhone', osVersion: '17.5.1', modelHint: 'iPhone SE (2nd/3rd gen) / 6-8',
      screen: { width: 375, height: 667, dpr: 2 },
      viewport: { width: 375, height: 553 },
      displayMode: 'standalone', secureContext: true, online: true,
      language: 'en-US', timeZone: 'America/Los_Angeles',
      hardwareConcurrency: 6,
      storage: { persisted: true, usage: 1024, quota: 100000 },
    },
    selfTest: null,
    events: [],
    eventsDropped: 0,
    transport: { queuedAt: null, flushAttempts: 0, wasOffline: false, reportsDropped: 0 },
    ...over,
  }
}

describe('log receiver', () => {
  let dir: string
  beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'freckle-logs-')) })
  afterEach(() => { rmSync(dir, { recursive: true, force: true }) })

  const post = (body: unknown, opts: { contentType?: string; raw?: string } = {}) =>
    handleReport({
      contentType: opts.contentType ?? 'application/json',
      body: opts.raw ?? JSON.stringify(body),
      logDir: dir,
    })

  it('writes exactly one file and returns its path', async () => {
    const res = await post(validReport())
    expect(res.status).toBe(200)
    expect(res.body).toMatchObject({ ok: true })
    const files = readdirSync(dir)
    expect(files).toHaveLength(1)
    expect(b(res).path).toContain(files[0])
  })

  it('names the file so it sorts chronologically and carries kind and reportId', async () => {
    await post(validReport())
    const name = readdirSync(dir)[0]!
    expect(name).toMatch(
      /^\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}\.\d{3}Z-user-report-00000000-0000-4000-8000-000000000001\.json$/,
    )
  })

  it('stamps receivedAt and clockSkewMs on the written file', async () => {
    await post(validReport({ createdAt: '2020-01-01T00:00:00.000Z' }))
    const written = JSON.parse(readFileSync(join(dir, readdirSync(dir)[0]!), 'utf8'))
    expect(written.receivedAt).toBeTruthy()
    expect(written.clockSkewMs).toBeGreaterThan(0)
  })

  it('is idempotent: the same reportId twice leaves exactly one file', async () => {
    const r = validReport()
    const a = await post(r)
    await new Promise((res) => setTimeout(res, 5)) // different server timestamp
    const b = await post({ ...r, summary: 'second attempt' })
    expect(a.status).toBe(200)
    expect(b.status).toBe(200)
    expect(readdirSync(dir)).toHaveLength(1)
    const written = JSON.parse(readFileSync(join(dir, readdirSync(dir)[0]!), 'utf8'))
    expect(written.summary).toBe('second attempt')
  })

  it('rejects an invalid payload with 400, names the failing path, and writes nothing', async () => {
    const bad = validReport() as unknown as Record<string, unknown>
    delete (bad.device as Record<string, unknown>).screen
    const res = await post(bad)
    expect(res.status).toBe(400)
    expect(b(res).ok).toBe(false)
    expect(b(res).error).toContain('/device')
    expect(readdirSync(dir)).toHaveLength(0)
  })

  it('rejects unparseable JSON with 400 and writes nothing', async () => {
    const res = await post(null, { raw: '{not json' })
    expect(res.status).toBe(400)
    expect(b(res).error).toMatch(/JSON/i)
    expect(readdirSync(dir)).toHaveLength(0)
  })

  it('rejects a non-JSON content type with 415', async () => {
    const res = await post(validReport(), { contentType: 'text/plain' })
    expect(res.status).toBe(415)
    expect(readdirSync(dir)).toHaveLength(0)
  })

  it('rejects an oversized body with 413 without parsing it', async () => {
    const res = await post(null, { raw: 'x'.repeat(MAX_BODY_BYTES + 1) })
    expect(res.status).toBe(413)
    expect(readdirSync(dir)).toHaveLength(0)
  })

  it('names both versions when schemaVersion is unknown', async () => {
    const res = await post(validReport({ schemaVersion: 2 as never }))
    expect(res.status).toBe(400)
    expect(b(res).error).toContain('2')
    expect(b(res).error).toContain('1')
    expect(readdirSync(dir)).toHaveLength(0)
  })

  // The hostile-QA test. kind and reportId both reach the filesystem path.
  it('refuses a traversal attempt in kind and writes nothing outside the log dir', async () => {
    const res = await post(validReport({ kind: '../../../etc/passwd' as never }))
    expect(res.status).toBe(400)
    expect(readdirSync(dir)).toHaveLength(0)
  })

  it('refuses a traversal attempt in reportId', async () => {
    const res = await post(validReport({ reportId: '../../evil' as never }))
    expect(res.status).toBe(400)
    expect(readdirSync(dir)).toHaveLength(0)
  })

  it('refuses a reportId that is not a v4 uuid even when it is path-safe', async () => {
    const res = await post(validReport({ reportId: 'not-a-uuid' as never }))
    expect(res.status).toBe(400)
    expect(b(res).error).toMatch(/reportId/)
  })

  it('creates the log directory when it does not exist yet', async () => {
    const nested = join(dir, 'a', 'b')
    const res = await handleReport({
      contentType: 'application/json',
      body: JSON.stringify(validReport()),
      logDir: nested,
    })
    expect(res.status).toBe(200)
    expect(readdirSync(nested)).toHaveLength(1)
  })

  it('returns 500 with a reason when the directory cannot be written', async () => {
    const res = await handleReport({
      contentType: 'application/json',
      body: JSON.stringify(validReport()),
      // A path under an existing *file* cannot be created as a directory.
      logDir: join(__filename, 'impossible'),
    })
    expect(res.status).toBe(500)
    expect(b(res).ok).toBe(false)
    expect(b(res).error.length).toBeGreaterThan(0)
  })

  it('accepts a full report carrying a self-test run', async () => {
    const res = await post(validReport({
      kind: 'self-test',
      selfTest: {
        startedAt: '2026-08-24T00:00:00.000Z',
        finishedAt: '2026-08-24T00:00:04.000Z',
        durationMs: 4000,
        counts: { pass: 7, fail: 1, skip: 0 },
        results: [{
          id: 'camera-frame', label: 'Camera', feature: 'harness',
          status: 'fail', durationMs: 120, detail: 'Camera blocked.',
          error: { name: 'NotAllowedError', message: 'denied' },
        }],
      },
    }))
    expect(res.status).toBe(200)
  })
})

describe('log receiver timestamp validation', () => {
  let dir: string
  beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'freckle-ts-')) })
  afterEach(() => { rmSync(dir, { recursive: true, force: true }) })

  it('rejects a createdAt that is not a parseable ISO timestamp', async () => {
    const res = await handleReport({
      contentType: 'application/json',
      body: JSON.stringify(validReport({ createdAt: 'yesterday-ish' })),
      logDir: dir,
    })
    expect(res.status).toBe(400)
    expect(b(res).ok).toBe(false)
    expect(readdirSync(dir)).toHaveLength(0)
  })
})
