import type { Check } from '../types'

export interface OfflineCacheDeps {
  /** Resolves true when the app shell is present in a cache. */
  matchShell?: () => Promise<boolean>
}

function defaultDeps(): OfflineCacheDeps {
  if (typeof caches === 'undefined') return {}
  return {
    matchShell: async () => {
      // Match the shell rather than killing the network mid-run: a check that
      // takes the app offline to prove it works offline is a check that can
      // strand the user with no way to send the report.
      const hit = await caches.match('/index.html') ?? await caches.match('/')
      return Boolean(hit)
    },
  }
}

export function createOfflineCacheCheck(deps?: OfflineCacheDeps): Check {
  return {
    id: 'offline-cache',
    label: 'App shell cached for offline',
    feature: 'harness',
    run: async () => {
      const d = deps ?? defaultDeps()
      if (!d.matchShell) {
        return {
          status: 'fail',
          detail:
            'The Cache API is unavailable, so nothing can be stored for offline use. ' +
            'It needs a secure context. Fix: open the https:// URL.',
        }
      }
      const cached = await d.matchShell()
      return cached
        ? { status: 'pass', detail: 'The app shell is cached, so it will load offline.' }
        : {
            status: 'fail',
            detail:
              'The app shell is not in any cache, so the app will not load offline. ' +
              'Fix: run "npm run phone" (the worker only registers in a production build), ' +
              'reload once while online, then re-run.',
          }
    },
  }
}
