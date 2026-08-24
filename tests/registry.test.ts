import { describe, it, expect, beforeEach } from 'vitest'
import {
  registerCheck,
  getChecks,
  runChecks,
  resetRegistry,
} from '../src/selftest/registry'

const ok = () => ({ status: 'pass' as const, detail: 'fine' })

describe('self-test registry', () => {
  beforeEach(() => resetRegistry())

  it('registers a check and returns it', () => {
    registerCheck({ id: 'a', label: 'A', feature: 'harness', run: async () => ok() })
    expect(getChecks().map((c) => c.id)).toEqual(['a'])
  })

  it('throws on a duplicate id and names the id', () => {
    registerCheck({ id: 'dup', label: 'A', feature: 'harness', run: async () => ok() })
    expect(() =>
      registerCheck({ id: 'dup', label: 'B', feature: 'harness', run: async () => ok() }),
    ).toThrowError(/dup/)
  })

  it('rejects a malformed id so it can never escape into a log key', () => {
    expect(() =>
      registerCheck({ id: 'Not Valid!', label: 'x', feature: 'f', run: async () => ok() }),
    ).toThrowError(/kebab-case/)
  })

  it('returns a result for every check even when one throws synchronously', async () => {
    registerCheck({ id: 'good', label: 'g', feature: 'f', run: async () => ok() })
    registerCheck({
      id: 'boom', label: 'b', feature: 'f',
      run: () => { throw new Error('sync boom') },
    })
    const run = await runChecks()
    expect(run.results).toHaveLength(2)
    expect(run.results.find((r) => r.id === 'boom')?.status).toBe('fail')
    expect(run.results.find((r) => r.id === 'boom')?.error?.message).toBe('sync boom')
    expect(run.results.find((r) => r.id === 'good')?.status).toBe('pass')
  })

  it('returns a result when a check rejects', async () => {
    registerCheck({
      id: 'rej', label: 'r', feature: 'f',
      run: async () => { throw new Error('async boom') },
    })
    const run = await runChecks()
    expect(run.results[0]?.status).toBe('fail')
    expect(run.results[0]?.error?.message).toBe('async boom')
  })

  // The iOS geolocation quirk: the callback never fires and the promise never
  // settles. The runner owns the timer; the AbortSignal is advisory.
  it('times out a check that never settles, and the run still completes', async () => {
    registerCheck({
      id: 'hang', label: 'h', feature: 'f', timeoutMs: 20,
      run: () => new Promise(() => {}),
    })
    registerCheck({ id: 'after', label: 'a', feature: 'f', run: async () => ok() })
    const run = await runChecks()
    expect(run.results.find((r) => r.id === 'hang')?.status).toBe('fail')
    expect(run.results.find((r) => r.id === 'hang')?.detail).toMatch(/timed out after 20ms/)
    expect(run.results.find((r) => r.id === 'after')?.status).toBe('pass')
  })

  it('aborts the signal it handed the check when the timeout fires', async () => {
    let aborted = false
    registerCheck({
      id: 'sig', label: 's', feature: 'f', timeoutMs: 20,
      run: (ctx) => new Promise((resolve) => {
        ctx.signal.addEventListener('abort', () => { aborted = true; resolve(ok()) })
      }),
    })
    await runChecks()
    expect(aborted).toBe(true)
  })

  it('counts pass/fail/skip and records durations', async () => {
    registerCheck({ id: 'p', label: 'p', feature: 'f', run: async () => ok() })
    registerCheck({ id: 's', label: 's', feature: 'f', run: async () => ({ status: 'skip' as const }) })
    registerCheck({ id: 'f', label: 'f', feature: 'f', run: async () => ({ status: 'fail' as const }) })
    const run = await runChecks()
    expect(run.counts).toEqual({ pass: 1, fail: 1, skip: 1 })
    expect(run.durationMs).toBeGreaterThanOrEqual(0)
    for (const r of run.results) expect(r.durationMs).toBeGreaterThanOrEqual(0)
  })

  it('can run a subset by id so a fix run can re-run one check', async () => {
    registerCheck({ id: 'one', label: '1', feature: 'f', run: async () => ok() })
    registerCheck({ id: 'two', label: '2', feature: 'f', run: async () => ok() })
    const run = await runChecks({ ids: ['two'] })
    expect(run.results.map((r) => r.id)).toEqual(['two'])
  })

  it('reports progress as each check settles', async () => {
    registerCheck({ id: 'one', label: '1', feature: 'f', run: async () => ok() })
    registerCheck({ id: 'two', label: '2', feature: 'f', run: async () => ok() })
    const seen: string[] = []
    await runChecks({ onResult: (r) => seen.push(r.id) })
    expect(seen).toEqual(['one', 'two'])
  })
})
