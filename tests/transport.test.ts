import { describe, it, expect, beforeEach, vi, afterEach } from 'vitest'
import { Transport } from '../src/diagnostics/transport'
import { ReportQueue } from '../src/diagnostics/queue'
import type { DeviceReport } from '../src/diagnostics/types'
import { serializeReport } from '../src/diagnostics/report'

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`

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
    displayMode: 'browser', secureContext: true, online: true,
    language: null, timeZone: null, hardwareConcurrency: null, storage: null,
  },
  selfTest: null,
  events: [],
  eventsDropped: 0,
  transport: { queuedAt: null, flushAttempts: 0, wasOffline: false, reportsDropped: 0 },
})

function newTransport(fetchImpl: typeof fetch) {
  const queue = new ReportQueue({
    dbName: `t-${Math.random().toString(36).slice(2)}`,
    capacity: 10,
  })
  const transport = new Transport({
    endpoint: '/api/device-logs',
    queue,
    fetchImpl,
    autoFlushMs: 0, // no background timer in tests
  })
  return { queue, transport }
}

const okResponse = (path = '.gstack/device-logs/x.json') =>
  new Response(JSON.stringify({ ok: true, path }), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  })

describe('Transport', () => {
  beforeEach(() => { vi.useRealTimers() })
  afterEach(() => { vi.restoreAllMocks() })

  it('POSTs a report as application/json and reports it sent', async () => {
    const fetchImpl = vi.fn(async (_url: RequestInfo | URL, _init?: RequestInit) =>
      okResponse('.gstack/device-logs/a.json'))
    const { transport } = newTransport(fetchImpl as unknown as typeof fetch)
    const result = await transport.send(makeReport(uuid(1)))
    expect(result.state).toBe('sent')
    expect(result.path).toBe('.gstack/device-logs/a.json')
    const init = fetchImpl.mock.calls[0]![1]!
    expect(init.method).toBe('POST')
    expect((init as RequestInit).headers).toMatchObject({ 'content-type': 'application/json' })
  })

  it('sends exactly the bytes Export would produce', async () => {
    const report = makeReport(uuid(2))
    const fetchImpl = vi.fn(async (_url: RequestInfo | URL, _init?: RequestInit) => okResponse())
    const { transport } = newTransport(fetchImpl as unknown as typeof fetch)
    await transport.send(report)
    const init = fetchImpl.mock.calls[0]![1]!
    expect(init.body).toBe(serializeReport(report))
  })

  it('queues on a network failure and says so', async () => {
    const fetchImpl = vi.fn(async () => { throw new TypeError('Failed to fetch') })
    const { transport, queue } = newTransport(fetchImpl as unknown as typeof fetch)
    const result = await transport.send(makeReport(uuid(3)))
    expect(result.state).toBe('queued')
    expect(result.reason).toContain('Failed to fetch')
    expect(await queue.size()).toBe(1)
  })

  it('queues on a 5xx (the server may recover) ', async () => {
    const fetchImpl = vi.fn(async () => new Response('boom', { status: 503 }))
    const { transport, queue } = newTransport(fetchImpl as unknown as typeof fetch)
    expect((await transport.send(makeReport(uuid(4)))).state).toBe('queued')
    expect(await queue.size()).toBe(1)
  })

  // A 400 means the payload is wrong. Retrying it forever would be a hot loop
  // against a server that will never accept it.
  it('fails permanently on a 400 and does NOT queue', async () => {
    const fetchImpl = vi.fn(async () =>
      new Response(JSON.stringify({ ok: false, error: 'schema: /device/screen' }), {
        status: 400, headers: { 'content-type': 'application/json' },
      }))
    const { transport, queue } = newTransport(fetchImpl as unknown as typeof fetch)
    const result = await transport.send(makeReport(uuid(5)))
    expect(result.state).toBe('failed')
    expect(result.reason).toContain('/device/screen')
    expect(await queue.size()).toBe(0)
  })

  it('flushes the queue on reconnect and drains it', async () => {
    let online = false
    const fetchImpl = vi.fn(async () => {
      if (!online) throw new TypeError('Failed to fetch')
      return okResponse()
    })
    const { transport, queue } = newTransport(fetchImpl as unknown as typeof fetch)
    await transport.send(makeReport(uuid(6)))
    await transport.send(makeReport(uuid(7)))
    expect(await queue.size()).toBe(2)

    online = true
    const flushed = await transport.flush()
    expect(flushed.sent).toBe(2)
    expect(await queue.size()).toBe(0)
  })

  it('flushes when the online event fires', async () => {
    let online = false
    const fetchImpl = vi.fn(async () => {
      if (!online) throw new TypeError('Failed to fetch')
      return okResponse()
    })
    const { transport, queue } = newTransport(fetchImpl as unknown as typeof fetch)
    transport.install()
    await transport.send(makeReport(uuid(8)))
    online = true
    globalThis.dispatchEvent(new Event('online'))
    await transport.idle()
    expect(await queue.size()).toBe(0)
    transport.uninstall()
  })

  // Two triggers (online event + timer) firing together must not double-POST.
  it('is single-flight: concurrent flushes do not double-send', async () => {
    let inFlight = 0
    let maxConcurrent = 0
    const fetchImpl = vi.fn(async () => {
      inFlight += 1
      maxConcurrent = Math.max(maxConcurrent, inFlight)
      await new Promise((r) => setTimeout(r, 5))
      inFlight -= 1
      return okResponse()
    })
    const { transport, queue } = newTransport(fetchImpl as unknown as typeof fetch)
    // Seed the queue directly so send() does not race the flush.
    await queue.enqueue(makeReport(uuid(9)))
    await queue.enqueue(makeReport(uuid(10)))

    const [a, b] = await Promise.all([transport.flush(), transport.flush()])
    expect(maxConcurrent).toBe(1)
    // Exactly two POSTs total across both flush calls, not four.
    expect(fetchImpl).toHaveBeenCalledTimes(2)
    // The second caller joins the in-flight pass rather than starting its own,
    // so both observe the same result rather than each draining the queue.
    expect(a).toBe(b)
    expect(a.sent).toBe(2)
    expect(await queue.size()).toBe(0)
  })

  it('leaves a report queued and records the error when a flush attempt fails', async () => {
    const fetchImpl = vi.fn(async () => { throw new TypeError('still offline') })
    const { transport, queue } = newTransport(fetchImpl as unknown as typeof fetch)
    await transport.send(makeReport(uuid(11)))
    const result = await transport.flush()
    expect(result.sent).toBe(0)
    expect(result.failed).toBe(1)
    expect((await queue.all())[0]!.attempts).toBeGreaterThanOrEqual(1)
  })

  it('stamps flushAttempts and wasOffline onto a report that was queued', async () => {
    let online = false
    const bodies: string[] = []
    const fetchImpl = vi.fn(async (_u: unknown, init: RequestInit) => {
      if (!online) throw new TypeError('Failed to fetch')
      bodies.push(init.body as string)
      return okResponse()
    })
    const { transport } = newTransport(fetchImpl as unknown as typeof fetch)
    await transport.send(makeReport(uuid(12)))
    online = true
    await transport.flush()
    const sent = JSON.parse(bodies[0]!)
    expect(sent.transport.wasOffline).toBe(true)
    expect(sent.transport.flushAttempts).toBeGreaterThanOrEqual(1)
    expect(sent.transport.queuedAt).toBeTruthy()
  })
})
