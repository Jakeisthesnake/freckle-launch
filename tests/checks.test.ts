import { describe, it, expect, vi } from 'vitest'
import { createCameraCheck } from '../src/selftest/checks/camera-frame'
import { createGeolocationCheck } from '../src/selftest/checks/geolocation-fix'
import { createSecureContextCheck } from '../src/selftest/checks/secure-context'
import { createDisplayModeCheck } from '../src/selftest/checks/display-mode'
import { createDeviceInfoCheck } from '../src/selftest/checks/device-info'
import { createServiceWorkerCheck } from '../src/selftest/checks/service-worker'
import { createOfflineCacheCheck } from '../src/selftest/checks/offline-cache'
import { createIndexedDbCheck } from '../src/selftest/checks/indexeddb-roundtrip'
import type { CheckContext } from '../src/selftest/types'

const ctx = (): CheckContext => ({
  signal: new AbortController().signal,
  log: () => {},
})

const run = (check: { run: (c: CheckContext) => unknown }) =>
  Promise.resolve(check.run(ctx())) as Promise<{
    status: string; detail?: string; data?: Record<string, unknown>
  }>

describe('camera-frame check', () => {
  const track = () => ({ stop: vi.fn(), kind: 'video', label: 'front' })

  it('passes when a frame with real dimensions is captured', async () => {
    const stopped = track()
    const check = createCameraCheck({
      getUserMedia: async () => ({ getTracks: () => [stopped] }) as unknown as MediaStream,
      grabFrame: async () => ({ width: 640, height: 480 }),
    })
    const r = await run(check)
    expect(r.status).toBe('pass')
    expect(r.data).toMatchObject({ width: 640, height: 480 })
    // Leaving the camera light on after a self-test would be alarming.
    expect(stopped.stop).toHaveBeenCalled()
  })

  it('fails with recovery instructions when permission was denied', async () => {
    const err = new Error('Permission denied')
    err.name = 'NotAllowedError'
    const check = createCameraCheck({
      getUserMedia: async () => { throw err },
      grabFrame: async () => ({ width: 1, height: 1 }),
    })
    const r = await run(check)
    expect(r.status).toBe('fail')
    // iOS never re-prompts after a denial, so the copy must say how to undo it.
    expect(r.detail).toMatch(/Settings/i)
    expect(r.detail).toMatch(/will not ask again|won't ask again/i)
  })

  it('fails and blames the insecure context when mediaDevices is missing', async () => {
    const check = createCameraCheck({ getUserMedia: undefined, grabFrame: async () => ({ width: 1, height: 1 }) })
    const r = await run(check)
    expect(r.status).toBe('fail')
    expect(r.detail).toMatch(/secure context/i)
  })

  it('fails when the frame comes back 0x0 even though nothing threw', async () => {
    const stopped = track()
    const check = createCameraCheck({
      getUserMedia: async () => ({ getTracks: () => [stopped] }) as unknown as MediaStream,
      grabFrame: async () => ({ width: 0, height: 0 }),
    })
    const r = await run(check)
    expect(r.status).toBe('fail')
    expect(r.detail).toMatch(/0x0|zero/i)
    expect(stopped.stop).toHaveBeenCalled()
  })

  it('fails with the device name when the camera is unavailable', async () => {
    const err = new Error('busy'); err.name = 'NotReadableError'
    const check = createCameraCheck({
      getUserMedia: async () => { throw err },
      grabFrame: async () => ({ width: 1, height: 1 }),
    })
    const r = await run(check)
    expect(r.status).toBe('fail')
    expect(r.detail).toContain('NotReadableError')
  })
})

describe('geolocation-fix check', () => {
  it('passes and reports coordinates plus accuracy', async () => {
    const check = createGeolocationCheck({
      getCurrentPosition: (ok) => ok({
        coords: { latitude: 37.8, longitude: -122.27, accuracy: 12 },
        timestamp: Date.now(),
      } as GeolocationPosition),
    })
    const r = await run(check)
    expect(r.status).toBe('pass')
    expect(r.data).toMatchObject({ accuracy: 12 })
    // Coordinates are rounded: this file gets read by an agent, not a surveyor.
    expect(String(r.data!.latitude)).toMatch(/^37\.8/)
  })

  it('fails with recovery copy when permission is denied', async () => {
    const check = createGeolocationCheck({
      getCurrentPosition: (_ok, err) =>
        err!({ code: 1, message: 'User denied Geolocation' } as GeolocationPositionError),
    })
    const r = await run(check)
    expect(r.status).toBe('fail')
    expect(r.detail).toMatch(/Settings/i)
  })

  it('fails distinctly when the position is unavailable', async () => {
    const check = createGeolocationCheck({
      getCurrentPosition: (_ok, err) =>
        err!({ code: 2, message: 'unavailable' } as GeolocationPositionError),
    })
    const r = await run(check)
    expect(r.status).toBe('fail')
    expect(r.detail).toMatch(/position/i)
  })

  it('fails when the geolocation API is absent entirely', async () => {
    const check = createGeolocationCheck({ getCurrentPosition: undefined })
    const r = await run(check)
    expect(r.status).toBe('fail')
    expect(r.detail).toMatch(/secure context|not available/i)
  })
})

describe('secure-context check', () => {
  it('passes in a secure context', async () => {
    expect((await run(createSecureContextCheck({ isSecureContext: true, protocol: 'https:' }))).status).toBe('pass')
  })
  it('fails loudly outside one, because iOS hides the APIs silently', async () => {
    const r = await run(createSecureContextCheck({ isSecureContext: false, protocol: 'http:' }))
    expect(r.status).toBe('fail')
    expect(r.detail).toMatch(/https/i)
  })
})

describe('display-mode check', () => {
  it('passes and reports standalone', async () => {
    const r = await run(createDisplayModeCheck({ displayMode: 'standalone' }))
    expect(r.status).toBe('pass')
    expect(r.data).toMatchObject({ displayMode: 'standalone' })
  })
  // Passing either way is the point: it reports which, it does not judge.
  it('passes in a browser tab but says so, and says how to fix it', async () => {
    const r = await run(createDisplayModeCheck({ displayMode: 'browser' }))
    expect(r.status).toBe('pass')
    expect(r.data).toMatchObject({ displayMode: 'browser' })
    expect(r.detail).toMatch(/Add to Home Screen/i)
  })
})

describe('device-info check', () => {
  it('passes and captures the fields a fix run needs', async () => {
    const r = await run(createDeviceInfoCheck())
    expect(r.status).toBe('pass')
    expect(r.data).toHaveProperty('userAgent')
    expect(r.data).toHaveProperty('screen')
    expect(r.data).toHaveProperty('osVersion')
  })
})

describe('service-worker check', () => {
  it('passes when a registration is active and its cache matches the build', async () => {
    const check = createServiceWorkerCheck({
      getRegistration: async () => ({ active: { state: 'activated' }, scope: '/' } as ServiceWorkerRegistration),
      cacheKeys: async () => ['freckle-shell-abc'],
      buildId: 'abc',
    })
    const r = await run(check)
    expect(r.status).toBe('pass')
    expect(r.data).toMatchObject({ cacheVersion: 'freckle-shell-abc' })
  })

  it('fails when there is no registration', async () => {
    const check = createServiceWorkerCheck({
      getRegistration: async () => undefined,
      cacheKeys: async () => [],
    })
    const r = await run(check)
    expect(r.status).toBe('fail')
    expect(r.detail).toMatch(/npm run phone|production build/i)
  })

  it('fails when a registration exists but no worker is active', async () => {
    const check = createServiceWorkerCheck({
      getRegistration: async () => ({ active: null, scope: '/' } as unknown as ServiceWorkerRegistration),
      cacheKeys: async () => [],
    })
    expect((await run(check)).status).toBe('fail')
  })

  // The stale-code trap: the SW is serving a cache from a different build.
  it('fails when the active cache version disagrees with the running build', async () => {
    const check = createServiceWorkerCheck({
      getRegistration: async () => ({ active: { state: 'activated' }, scope: '/' } as ServiceWorkerRegistration),
      cacheKeys: async () => ['freckle-shell-OLD'],
      buildId: 'NEW',
    })
    const r = await run(check)
    expect(r.status).toBe('fail')
    expect(r.detail).toMatch(/stale/i)
  })
})

describe('offline-cache check', () => {
  it('passes when the app shell is in the cache', async () => {
    const check = createOfflineCacheCheck({ matchShell: async () => true })
    expect((await run(check)).status).toBe('pass')
  })
  it('fails when the shell was never cached', async () => {
    const r = await run(createOfflineCacheCheck({ matchShell: async () => false }))
    expect(r.status).toBe('fail')
    expect(r.detail).toMatch(/offline/i)
  })
  it('fails when the Cache API is missing', async () => {
    const r = await run(createOfflineCacheCheck({ matchShell: undefined }))
    expect(r.status).toBe('fail')
  })
})

describe('indexeddb-roundtrip check', () => {
  it('passes on a real write/read/delete round trip', async () => {
    const r = await run(createIndexedDbCheck())
    expect(r.status).toBe('pass')
  })

  it('fails with the error name when IndexedDB rejects the write', async () => {
    const boom = new Error('quota'); boom.name = 'QuotaExceededError'
    const r = await run(createIndexedDbCheck({ roundTrip: async () => { throw boom } }))
    expect(r.status).toBe('fail')
    expect(r.detail).toContain('QuotaExceededError')
  })

  it('fails when the value read back does not match what was written', async () => {
    const r = await run(createIndexedDbCheck({ roundTrip: async () => 'wrong-value' }))
    expect(r.status).toBe('fail')
    expect(r.detail).toMatch(/did not match|mismatch/i)
  })
})

/*
 * Regression companion to the buildId test in report.test.ts: with no explicit
 * buildId the check must still resolve one, or the stale-cache comparison is
 * silently skipped and a stale device reports "pass".
 */
describe('service-worker check resolves a build id without being handed one', () => {
  it('detects staleness using the compiled-in build id', async () => {
    const check = createServiceWorkerCheck({
      getRegistration: async () => ({ active: { state: 'activated' }, scope: '/' } as ServiceWorkerRegistration),
      cacheKeys: async () => ['freckle-shell-definitely-not-this-build'],
      // no buildId passed on purpose
    })
    const r = await run(check)
    expect(r.status).toBe('fail')
    expect(r.detail).toMatch(/stale/i)
    expect(r.data!.buildId).toBeTruthy()
  })
})
