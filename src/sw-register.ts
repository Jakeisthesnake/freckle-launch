import { CACHE_PREFIX } from './selftest/checks/service-worker'

/**
 * Register the service worker, tagged with this build's id.
 *
 * The `?v=` parameter is what makes an update actually take: the browser
 * byte-compares the worker script, so a changed query string is what tells it a
 * new worker exists. It also names the cache, which is how the self-test
 * detects that a device is serving stale code.
 *
 * Dev builds skip registration entirely. A Vite dev server serves unbundled
 * modules from paths that cannot be honestly precached, and a worker that
 * claims offline support it does not have is worse than none.
 */
export async function registerServiceWorker(): Promise<void> {
  if (!import.meta.env.PROD) return
  if (typeof navigator === 'undefined' || !navigator.serviceWorker) return

  try {
    const registration = await navigator.serviceWorker.register(
      `/sw.js?v=${encodeURIComponent(__BUILD_ID__)}`,
      { scope: '/' },
    )
    await registration.update().catch(() => undefined)
    void readCacheVersion()
  } catch (e) {
    // Never fatal: the app must still run (and still be able to send a report
    // saying the worker failed) when registration is refused.
    console.warn('service worker registration failed', e)
  }
}

/** Cache the live cache name on globalThis so report assembly can read it
 *  synchronously when a report is built. */
async function readCacheVersion(): Promise<void> {
  try {
    if (typeof caches === 'undefined') return
    const keys = await caches.keys()
    const version = keys.find((k) => k.startsWith(CACHE_PREFIX))
    if (version) (globalThis as { __SW_CACHE_VERSION__?: string }).__SW_CACHE_VERSION__ = version
  } catch {
    /* not fatal */
  }
}
