import { registerCheck } from './registry'
import { createSecureContextCheck } from './checks/secure-context'
import { createDisplayModeCheck } from './checks/display-mode'
import { createDeviceInfoCheck } from './checks/device-info'
import { createServiceWorkerCheck } from './checks/service-worker'
import { createOfflineCacheCheck } from './checks/offline-cache'
import { createIndexedDbCheck } from './checks/indexeddb-roundtrip'
import { createCameraCheck } from './checks/camera-frame'
import { createGeolocationCheck } from './checks/geolocation-fix'

export * from './registry'
export type * from './types'

let registered = false

/**
 * Register the harness's own checks.
 *
 * Order matters. `secure-context` runs first because when it fails it explains
 * why camera, geolocation, service worker and cache all fail too. The two
 * permission-prompting checks run last, so everything that needs no human is
 * already green by the time iOS puts a sheet on screen.
 *
 * A later queue feature adds its checks by calling `registerCheck` from its own
 * module and importing that module here. See docs/SELF-TEST.md.
 */
export function registerBuiltinChecks(): void {
  if (registered) return
  registered = true
  registerCheck(createSecureContextCheck())
  registerCheck(createDisplayModeCheck())
  registerCheck(createDeviceInfoCheck())
  registerCheck(createServiceWorkerCheck())
  registerCheck(createOfflineCacheCheck())
  registerCheck(createIndexedDbCheck())
  registerCheck(createCameraCheck())
  registerCheck(createGeolocationCheck())
}
