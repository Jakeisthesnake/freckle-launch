import type { Check } from '../types'
import { collectDeviceInfo, readStorageInfo } from '../../diagnostics/device'

/**
 * Never fails. Its job is to capture the context every other finding is read
 * against: which iOS, which screen, which locale, how much storage is left.
 */
export function createDeviceInfoCheck(): Check {
  return {
    id: 'device-info',
    label: 'Device and iOS version',
    feature: 'harness',
    run: async () => {
      const info = collectDeviceInfo()
      const storage = await readStorageInfo()
      return {
        status: 'pass',
        detail: [info.modelHint ?? info.platform ?? 'unknown device', info.osVersion ? `iOS ${info.osVersion}` : null]
          .filter(Boolean)
          .join(', '),
        data: { ...info, storage },
      }
    },
  }
}
