import type { Check } from '../types'

export interface SecureContextDeps {
  isSecureContext?: boolean
  protocol?: string
}

/**
 * The check that explains every other failure.
 *
 * Outside a secure context iOS does not merely deny camera and geolocation, it
 * hides the APIs entirely, so every downstream check fails with a confusing
 * "undefined is not an object". Running this first turns six mystery failures
 * into one actionable one.
 */
export function createSecureContextCheck(deps: SecureContextDeps = {}): Check {
  return {
    id: 'secure-context',
    label: 'Secure context (HTTPS)',
    feature: 'harness',
    run: () => {
      const secure = deps.isSecureContext ?? globalThis.isSecureContext
      const protocol = deps.protocol ?? globalThis.location?.protocol ?? 'unknown'
      if (secure) {
        return { status: 'pass', detail: `Secure context over ${protocol}`, data: { protocol } }
      }
      return {
        status: 'fail',
        detail:
          `Not a secure context (protocol ${protocol}), so iOS hides the camera and ` +
          `geolocation APIs entirely rather than prompting. ` +
          `Fix: open the https:// URL printed by "npm run phone", not the http:// one.`,
        data: { protocol },
      }
    },
  }
}
