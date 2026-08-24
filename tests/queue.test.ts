import { describe, it, expect, beforeEach } from 'vitest'
import { ReportQueue } from '../src/diagnostics/queue'
import type { DeviceReport } from '../src/diagnostics/types'

const makeReport = (id: string): DeviceReport => ({
  schemaVersion: 1,
  reportId: id,
  kind: 'user-report',
  createdAt: '2026-08-24T00:00:00.000Z',
  summary: 'test',
  failures: [],
  note: null,
  app: { version: '0', buildId: 'b', swCacheVersion: null, route: '#/', state: {} },
  device: {
    userAgent: 'test', platform: null, osVersion: null, modelHint: null,
    screen: { width: 375, height: 667, dpr: 2 },
    viewport: { width: 375, height: 553 },
    displayMode: 'browser', secureContext: true, online: false,
    language: null, timeZone: null, hardwareConcurrency: null, storage: null,
  },
  selfTest: null,
  events: [],
  eventsDropped: 0,
  transport: { queuedAt: null, flushAttempts: 0, wasOffline: true, reportsDropped: 0 },
})

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`

describe('ReportQueue', () => {
  let q: ReportQueue

  beforeEach(async () => {
    q = new ReportQueue({ dbName: `q-${Math.random().toString(36).slice(2)}`, capacity: 3 })
    await q.clear()
  })

  it('round-trips a report through IndexedDB', async () => {
    await q.enqueue(makeReport(uuid(1)))
    const all = await q.all()
    expect(all).toHaveLength(1)
    expect(all[0]!.report.reportId).toBe(uuid(1))
  })

  it('survives a new queue instance against the same database (a reload)', async () => {
    const dbName = `persist-${Math.random().toString(36).slice(2)}`
    const first = new ReportQueue({ dbName, capacity: 3 })
    await first.enqueue(makeReport(uuid(2)))
    const second = new ReportQueue({ dbName, capacity: 3 })
    expect((await second.all())[0]!.report.reportId).toBe(uuid(2))
  })

  it('replaces rather than duplicating when the same reportId is enqueued twice', async () => {
    await q.enqueue(makeReport(uuid(3)))
    await q.enqueue(makeReport(uuid(3)))
    expect(await q.size()).toBe(1)
  })

  it('drops the oldest past capacity and counts the drops', async () => {
    for (let i = 1; i <= 5; i += 1) await q.enqueue(makeReport(uuid(i)))
    const all = await q.all()
    expect(all).toHaveLength(3)
    expect(all.map((e) => e.report.reportId)).toEqual([uuid(3), uuid(4), uuid(5)])
    expect(await q.droppedCount()).toBe(2)
  })

  it('removes a delivered report', async () => {
    await q.enqueue(makeReport(uuid(6)))
    await q.remove(uuid(6))
    expect(await q.size()).toBe(0)
  })

  it('records attempts and the last error against a queued entry', async () => {
    await q.enqueue(makeReport(uuid(7)))
    await q.markAttempt(uuid(7), 'Failed to fetch')
    await q.markAttempt(uuid(7), 'Failed to fetch')
    const entry = (await q.all())[0]!
    expect(entry.attempts).toBe(2)
    expect(entry.lastError).toBe('Failed to fetch')
  })

  it('reports zero size on an empty queue rather than throwing', async () => {
    expect(await q.size()).toBe(0)
    expect(await q.all()).toEqual([])
  })
})
