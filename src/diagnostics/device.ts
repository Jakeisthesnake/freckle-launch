import type { DeviceInfo } from './types'

/**
 * Parse the iOS version out of a Safari user-agent.
 *
 * `Mozilla/5.0 (iPhone; CPU iPhone OS 17_5_1 like Mac OS X) ...` -> `17.5.1`
 * Returns null rather than guessing when the shape is unfamiliar, because a
 * wrong OS version in a log is worse than an absent one.
 */
export function parseOsVersion(userAgent: string): string | null {
  const ios = /(?:iPhone|CPU) OS (\d+)[._](\d+)(?:[._](\d+))?/.exec(userAgent)
  if (ios) return [ios[1], ios[2], ios[3]].filter(Boolean).join('.')
  const mac = /Mac OS X (\d+)[._](\d+)(?:[._](\d+))?/.exec(userAgent)
  if (mac) return [mac[1], mac[2], mac[3]].filter(Boolean).join('.')
  const android = /Android (\d+(?:\.\d+)*)/.exec(userAgent)
  if (android) return android[1] ?? null
  return null
}

/**
 * Best-effort device model.
 *
 * The web platform exposes no model identifier at all, so this is inferred from
 * the CSS viewport. It is explicitly a hint and named `modelHint` in the schema
 * so nobody downstream mistakes it for ground truth.
 */
export function inferModelHint(
  userAgent: string,
  width: number,
  height: number,
): string | null {
  if (!/iPhone/.test(userAgent)) return null
  const short = Math.min(width, height)
  const long = Math.max(width, height)
  if (short === 320 && long === 568) return 'iPhone SE (1st gen) / 5s'
  if (short === 375 && long === 667) return 'iPhone SE (2nd/3rd gen) / 6-8'
  if (short === 414 && long === 736) return 'iPhone 6-8 Plus'
  if (short === 375 && long === 812) return 'iPhone X / XS / 11 Pro'
  if (short === 390 && long === 844) return 'iPhone 12/13/14'
  if (short === 393 && long === 852) return 'iPhone 14 Pro / 15'
  return 'iPhone (unrecognized size)'
}

export function detectDisplayMode(): 'standalone' | 'browser' {
  // iOS predates the standard and only supports navigator.standalone; other
  // browsers only support the media query. Check both.
  const legacy = (navigator as Navigator & { standalone?: boolean }).standalone
  if (legacy === true) return 'standalone'
  if (typeof matchMedia === 'function' && matchMedia('(display-mode: standalone)').matches) {
    return 'standalone'
  }
  return 'browser'
}

/**
 * iOS evicts script-writable storage for sites that were never added to the
 * Home Screen. Capturing this means a missing queue can be told apart from a
 * queue that was never written.
 */
export async function readStorageInfo(): Promise<DeviceInfo['storage']> {
  const storage = navigator.storage as StorageManager | undefined
  if (!storage) return null
  let persisted: boolean | null = null
  let usage: number | null = null
  let quota: number | null = null
  try {
    if (typeof storage.persisted === 'function') persisted = await storage.persisted()
  } catch { /* Safari can throw here; absent is the honest answer */ }
  try {
    if (typeof storage.estimate === 'function') {
      const e = await storage.estimate()
      usage = e.usage ?? null
      quota = e.quota ?? null
    }
  } catch { /* same */ }
  return { persisted, usage, quota }
}

/** Ask for durable storage so the offline queue survives. Best effort: iOS may
 *  simply say no, and the Export button is the documented fallback. */
export async function requestPersistentStorage(): Promise<boolean> {
  try {
    const storage = navigator.storage as StorageManager | undefined
    if (!storage || typeof storage.persist !== 'function') return false
    return await storage.persist()
  } catch {
    return false
  }
}

export function collectDeviceInfo(
  overrides: Partial<DeviceInfo> = {},
): DeviceInfo {
  const ua = navigator.userAgent ?? ''
  const width = window.innerWidth
  const height = window.innerHeight
  return {
    userAgent: ua,
    platform: navigator.platform ?? null,
    osVersion: parseOsVersion(ua),
    modelHint: inferModelHint(ua, screen.width, screen.height),
    screen: {
      width: screen.width,
      height: screen.height,
      dpr: window.devicePixelRatio ?? 1,
    },
    viewport: { width, height },
    displayMode: detectDisplayMode(),
    secureContext: Boolean(globalThis.isSecureContext),
    online: navigator.onLine !== false,
    language: navigator.language ?? null,
    timeZone: safeTimeZone(),
    hardwareConcurrency: navigator.hardwareConcurrency ?? null,
    storage: null,
    ...overrides,
  }
}

function safeTimeZone(): string | null {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone ?? null
  } catch {
    return null
  }
}
