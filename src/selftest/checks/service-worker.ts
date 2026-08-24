import type { Check } from '../types'
import { BUILD_ID } from '../../build-info'

export const CACHE_PREFIX = 'freckle-shell-'

export interface ServiceWorkerDeps {
  getRegistration?: () => Promise<ServiceWorkerRegistration | undefined>
  cacheKeys?: () => Promise<string[]>
  buildId?: string
}

function defaultDeps(): ServiceWorkerDeps {
  return {
    ...(typeof navigator !== 'undefined' && navigator.serviceWorker
      ? { getRegistration: () => navigator.serviceWorker.getRegistration() }
      : {}),
    ...(typeof caches !== 'undefined' ? { cacheKeys: () => caches.keys() } : {}),
  }
}

/**
 * Confirms a service worker is active AND that the cache it is serving belongs
 * to the build that is running.
 *
 * The second half is the point. A stale service worker keeps serving last
 * week's bundle until every tab closes, which on a Home Screen app is almost
 * never. Without this, a device log cannot distinguish "bug in the new code"
 * from "phone is not running the new code", and every other finding in the log
 * becomes untrustworthy.
 */
export function createServiceWorkerCheck(deps?: ServiceWorkerDeps): Check {
  return {
    id: 'service-worker',
    label: 'Service worker registered',
    feature: 'harness',
    run: async () => {
      const d = deps ?? defaultDeps()
      if (!d.getRegistration) {
        return {
          status: 'fail',
          detail:
            'navigator.serviceWorker is unavailable. It needs a secure context. ' +
            'Fix: open the https:// URL.',
        }
      }

      const registration = await d.getRegistration()
      if (!registration) {
        return {
          status: 'fail',
          detail:
            'No service worker is registered, so the app cannot load offline. ' +
            'The worker only registers in a production build. ' +
            'Fix: run "npm run phone" rather than "npm run dev", then reload.',
        }
      }
      if (!registration.active) {
        return {
          status: 'fail',
          detail:
            'A service worker is registered but none is active yet (it may still be ' +
            'installing). Fix: reload the page once and re-run the self-test.',
          data: { scope: registration.scope },
        }
      }

      const keys = (await d.cacheKeys?.()) ?? []
      const cacheVersion = keys.find((k) => k.startsWith(CACHE_PREFIX)) ?? null
      const buildId = d.buildId ?? readBuildId()

      if (cacheVersion && buildId && !cacheVersion.endsWith(buildId)) {
        return {
          status: 'fail',
          detail:
            `The active service worker is serving a stale cache: it holds ` +
            `"${cacheVersion}" but this build is "${buildId}". The device is running ` +
            `older code than you just built, so treat every other result here as suspect. ` +
            `Fix: close every tab of this app (or delete and re-add the Home Screen icon) ` +
            `and reopen it.`,
          data: { cacheVersion, buildId, scope: registration.scope },
        }
      }

      return {
        status: 'pass',
        detail: `Active, serving ${cacheVersion ?? 'no named cache yet'}.`,
        data: { cacheVersion, buildId, scope: registration.scope },
      }
    },
  }
}

function readBuildId(): string | null {
  return BUILD_ID || null
}
