import { describe, it, expect, beforeEach, vi } from 'vitest'
import { Recorder } from '../src/diagnostics/recorder'

describe('Recorder', () => {
  let rec: Recorder
  beforeEach(() => { rec = new Recorder({ capacity: 4 }) })

  it('records events in order with increasing seq', () => {
    rec.record({ level: 'info', type: 'step', message: 'one' })
    rec.record({ level: 'info', type: 'step', message: 'two' })
    const events = rec.snapshot()
    expect(events.map((e) => e.message)).toEqual(['one', 'two'])
    expect(events.map((e) => e.seq)).toEqual([1, 2])
  })

  it('drops the oldest when the buffer wraps and counts the drops', () => {
    for (const m of ['a', 'b', 'c', 'd', 'e', 'f']) {
      rec.record({ level: 'info', type: 'step', message: m })
    }
    expect(rec.snapshot().map((e) => e.message)).toEqual(['c', 'd', 'e', 'f'])
    expect(rec.droppedCount()).toBe(2)
    // seq keeps counting past the drops, so the gap is visible in the log
    expect(rec.snapshot()[0]?.seq).toBe(3)
  })

  it('truncates an over-long message rather than rejecting it', () => {
    rec.record({ level: 'error', type: 'onerror', message: 'x'.repeat(5000) })
    expect(rec.snapshot()[0]!.message.length).toBeLessThanOrEqual(4000)
  })

  it('counts errors so the summary line can be derived', () => {
    rec.record({ level: 'error', type: 'onerror', message: 'bad' })
    rec.record({ level: 'warn', type: 'x', message: 'meh' })
    rec.record({ level: 'error', type: 'unhandledrejection', message: 'worse' })
    expect(rec.errorCount()).toBe(2)
  })

  // The recursion this guards against: transport fails -> logs via console.error
  // -> recorder captures it -> triggers a flush -> transport fails -> ...
  it('does not recurse when recording re-enters through the console hook', () => {
    const captured: string[] = []
    const reentrant: Recorder = new Recorder({
      capacity: 10,
      onRecord: () => {
        // Simulates the console hook firing during a record().
        reentrant.record({ level: 'error', type: 'console.error', message: 'inner' })
        captured.push('onRecord')
      },
    })
    reentrant.record({ level: 'error', type: 'outer', message: 'outer' })
    expect(captured).toHaveLength(1)
    expect(reentrant.snapshot().map((e) => e.message)).toEqual(['outer'])
  })

  it('installs and uninstalls global handlers without leaking', () => {
    const add = vi.spyOn(globalThis, 'addEventListener')
    const remove = vi.spyOn(globalThis, 'removeEventListener')
    const r = new Recorder({ capacity: 4 })
    r.install()
    expect(add).toHaveBeenCalledWith('error', expect.any(Function))
    expect(add).toHaveBeenCalledWith('unhandledrejection', expect.any(Function))
    r.uninstall()
    expect(remove).toHaveBeenCalledWith('error', expect.any(Function))
    add.mockRestore(); remove.mockRestore()
  })

  it('captures an unhandled rejection into the buffer', () => {
    const r = new Recorder({ capacity: 4 })
    r.install()
    const ev = new Event('unhandledrejection') as Event & { reason?: unknown }
    ev.reason = new Error('rejected!')
    globalThis.dispatchEvent(ev)
    r.uninstall()
    const e = r.snapshot().find((x) => x.type === 'unhandledrejection')
    expect(e?.message).toContain('rejected!')
    expect(e?.level).toBe('error')
  })

  it('clears', () => {
    rec.record({ level: 'info', type: 'x', message: 'a' })
    rec.clear()
    expect(rec.snapshot()).toEqual([])
    expect(rec.droppedCount()).toBe(0)
  })
})
