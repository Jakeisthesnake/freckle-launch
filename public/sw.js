/*
 * Service worker for the freckle device harness.
 *
 * Hand-written rather than generated, because the whole file is 90 lines and
 * Workbox would be a dependency plus a build step to own the same behaviour.
 *
 * The cache name carries the build id, which arrives as a `?v=` query parameter
 * at registration time. That matters more than it looks: a service worker keeps
 * serving its old cache until every client closes, which on a Home Screen app
 * is almost never. Naming the cache after the build lets the `service-worker`
 * self-test notice that the device is running stale code, so a device log can
 * say "you are debugging last week's bundle" instead of sending someone hunting
 * for a bug that is already fixed.
 */

const BUILD_ID = new URL(self.location.href).searchParams.get('v') || 'dev'
const CACHE = `freckle-shell-${BUILD_ID}`

/* The shell only. Hashed assets are cached on first fetch, which keeps this
 * list from going stale every build. */
const SHELL = ['/', '/index.html', '/manifest.webmanifest', '/icons/icon-192.png']

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE)
      // addAll is all-or-nothing; one 404 would leave the app with no cache at
      // all, so each entry is allowed to fail on its own.
      await Promise.all(
        SHELL.map((url) => cache.add(url).catch(() => undefined)),
      )
      // Take over immediately rather than waiting for every tab to close.
      await self.skipWaiting()
    })(),
  )
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys()
      await Promise.all(
        keys
          .filter((k) => k.startsWith('freckle-shell-') && k !== CACHE)
          .map((k) => caches.delete(k)),
      )
      await self.clients.claim()
    })(),
  )
})

self.addEventListener('fetch', (event) => {
  const request = event.request

  /*
   * Non-GET requests are passed straight through, untouched.
   *
   * This line is load-bearing. The Cache API cannot match a POST, so an
   * unconditional respondWith(caches.match(request)) resolves to undefined and
   * turns every diagnostics POST into a TypeError. The symptom is that reports
   * silently stop arriving, but only once the app is installed to the Home
   * Screen and the worker is actually running.
   */
  if (request.method !== 'GET') return

  const url = new URL(request.url)

  // Never cache the diagnostics API or cross-origin requests.
  if (url.origin !== self.location.origin) return
  if (url.pathname.startsWith('/api/')) return

  event.respondWith(
    (async () => {
      const cached = await caches.match(request)
      if (cached) {
        // Refresh in the background so the next launch is current.
        event.waitUntil(refresh(request))
        return cached
      }
      try {
        const response = await fetch(request)
        if (response && response.ok && response.type === 'basic') {
          const cache = await caches.open(CACHE)
          await cache.put(request, response.clone())
        }
        return response
      } catch (e) {
        // Offline and not cached. For a navigation, fall back to the shell so
        // the app opens rather than showing Safari's error page.
        if (request.mode === 'navigate') {
          const shell = await caches.match('/index.html') || await caches.match('/')
          if (shell) return shell
        }
        throw e
      }
    })(),
  )
})

async function refresh(request) {
  try {
    const response = await fetch(request)
    if (response && response.ok && response.type === 'basic') {
      const cache = await caches.open(CACHE)
      await cache.put(request, response.clone())
    }
  } catch {
    /* offline: the cached copy is still good */
  }
}

// Lets the page ask which cache is live without guessing.
self.addEventListener('message', (event) => {
  if (event.data === 'cache-version') {
    event.source?.postMessage({ type: 'cache-version', cache: CACHE, buildId: BUILD_ID })
  }
})
