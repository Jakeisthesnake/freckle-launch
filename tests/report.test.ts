import { describe, it, expect } from 'vitest'
import { buildReport, summarize } from '../src/diagnostics/report'
import type { SelfTestRun } from '../src/selftest/types'
import { Recorder } from '../src/diagnostics/recorder'

const run = (fail: number, pass: number): SelfTestRun => ({
  startedAt: '2026-08-24T00:00:00.000Z',
  finishedAt: '2026-08-24T00:00:04.000Z',
  durationMs: 4000,
  counts: { pass, fail, skip: 0 },
  results: [
    ...Array.from({ length: fail }, (_, i) => ({
      id: `f${i}`, label: `F${i}`, feature: 'harness',
      status: 'fail' as const, durationMs: 1, detail: `broke ${i}`,
    })),
    ...Array.from({ length: pass }, (_, i) => ({
      id: `p${i}`, label: `P${i}`, feature: 'harness',
      status: 'pass' as const, durationMs: 1,
    })),
  ],
})

describe('summarize', () => {
  it('leads with failures because that is the triage line', () => {
    expect(summarize(run(3, 5), 2)).toBe('3 of 8 self-test checks failed; 2 uncaught errors')
  })
  it('says everything passed when it did', () => {
    expect(summarize(run(0, 8), 0)).toBe('all 8 self-test checks passed; no errors')
  })
  it('handles no self-test at all', () => {
    expect(summarize(null, 1)).toBe('no self-test run; 1 uncaught error')
  })
  it('singularizes one error', () => {
    expect(summarize(null, 1)).toContain('1 uncaught error')
    expect(summarize(null, 2)).toContain('2 uncaught errors')
  })
  it('reports a clean slate', () => {
    expect(summarize(null, 0)).toBe('no self-test run; no errors')
  })
})

describe('buildReport', () => {
  const base = {
    kind: 'user-report' as const,
    note: 'the camera screen was blank',
    route: '#/self-test',
    selfTest: run(2, 6),
  }

  it('produces a schema-shaped report with a uuid reportId', () => {
    const r = buildReport({ ...base, recorder: new Recorder({ capacity: 10 }) })
    expect(r.schemaVersion).toBe(1)
    expect(r.reportId).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/)
    expect(r.kind).toBe('user-report')
  })

  it('denormalizes every failure to the top level', () => {
    const rec = new Recorder({ capacity: 10 })
    rec.record({ level: 'error', type: 'onerror', message: 'kaboom' })
    const r = buildReport({ ...base, recorder: rec })
    expect(r.failures).toHaveLength(3) // 2 failed checks + 1 error
    expect(r.failures.filter((f) => f.source === 'self-test')).toHaveLength(2)
    expect(r.failures.find((f) => f.source === 'error')?.detail).toContain('kaboom')
  })

  it('caps the note and strips control characters (it reaches an agent prompt)', () => {
    const NUL = String.fromCharCode(0)
    const BEL = String.fromCharCode(7)
    const ESC = String.fromCharCode(27)
    const r = buildReport({
      ...base,
      note: `line one\nline two\t${NUL}${BEL}${ESC}[31m` + 'x'.repeat(5000),
      recorder: new Recorder({ capacity: 10 }),
    })
    expect(r.note!.length).toBeLessThanOrEqual(4000)
    expect(r.note).not.toContain(NUL)
    expect(r.note).not.toContain(BEL)
    expect(r.note).not.toContain(ESC) // no ANSI escapes into a terminal-read log
    expect(r.note).toContain('\n') // newlines and tabs are legitimate
    expect(r.note).toContain('\t')
  })

  it('normalizes an empty or whitespace-only note to null', () => {
    const r = buildReport({ ...base, note: '   ', recorder: new Recorder({ capacity: 10 }) })
    expect(r.note).toBeNull()
  })

  it('carries the drop count so a truncated log announces itself', () => {
    const rec = new Recorder({ capacity: 2 })
    for (const m of ['a', 'b', 'c', 'd']) rec.record({ level: 'info', type: 's', message: m })
    const r = buildReport({ ...base, recorder: rec })
    expect(r.eventsDropped).toBe(2)
  })

  it('is deterministic given the same inputs except for id and timestamps', () => {
    const rec = new Recorder({ capacity: 10 })
    const a = buildReport({ ...base, recorder: rec })
    const b = buildReport({ ...base, recorder: rec })
    const strip = (r: Record<string, unknown>) => ({ ...r, reportId: '', createdAt: '' })
    expect(strip(a as never)).toEqual(strip(b as never))
  })
})

/*
 * Regression: Vite's `define` substitutes the IDENTIFIER at compile time. An
 * earlier version read `globalThis['__BUILD_ID__']`, which is never assigned,
 * so every shipped report carried buildId "unknown" and the service-worker
 * check silently skipped its stale-cache comparison and reported a pass.
 * Caught by reading a real generated log, not by a test — hence this test.
 */
describe('build constants reach the report', () => {
  it('stamps a concrete buildId and version, never a placeholder', () => {
    const r = buildReport({
      kind: 'self-test', route: '#/', recorder: new Recorder({ capacity: 4 }),
    })
    expect(r.app.buildId).toBeTruthy()
    expect(r.app.buildId).not.toBe('unknown')
    expect(r.app.version).toBeTruthy()
    expect(r.app.version).not.toBe('0.0.0')
  })
})
