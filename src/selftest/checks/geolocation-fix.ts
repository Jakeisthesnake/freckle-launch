import type { Check } from '../types'

export interface GeolocationDeps {
  getCurrentPosition?: (
    onSuccess: PositionCallback,
    onError?: PositionErrorCallback,
    options?: PositionOptions,
  ) => void
}

function defaultDeps(): GeolocationDeps {
  const geo = typeof navigator !== 'undefined' ? navigator.geolocation : undefined
  return geo ? { getCurrentPosition: geo.getCurrentPosition.bind(geo) } : {}
}

/**
 * Asks for one position fix.
 *
 * Wrapped in a promise that the registry then races against its own timer,
 * because iOS `getCurrentPosition` can call neither callback when the
 * permission state is odd. That is the exact hang the runner-owned timeout in
 * registry.ts exists for.
 */
export function createGeolocationCheck(deps?: GeolocationDeps): Check {
  return {
    id: 'geolocation-fix',
    label: 'Geolocation returns a fix',
    feature: 'harness',
    requiresGesture: true,
    timeoutMs: 15_000,
    run: async () => {
      const d = deps ?? defaultDeps()
      if (!d.getCurrentPosition) {
        return {
          status: 'fail',
          detail:
            'navigator.geolocation is not available. iOS hides it outside a secure context. ' +
            'Fix: open the https:// URL.',
        }
      }

      return new Promise((resolve) => {
        d.getCurrentPosition!(
          (position) => {
            const { latitude, longitude, accuracy, altitude } = position.coords
            resolve({
              status: 'pass',
              detail: `Fix acquired, accurate to about ${Math.round(accuracy)}m.`,
              data: {
                // Rounded to ~1m. This file is read by an agent debugging an app,
                // not by a surveyor, and it lands in a file on disk.
                latitude: Number(latitude.toFixed(5)),
                longitude: Number(longitude.toFixed(5)),
                accuracy,
                altitude: altitude ?? null,
              },
            })
          },
          (error) => resolve({ status: 'fail', detail: geolocationErrorHelp(error) }),
          { enableHighAccuracy: true, timeout: 12_000, maximumAge: 0 },
        )
      })
    },
  }
}

function geolocationErrorHelp(error: GeolocationPositionError): string {
  switch (error.code) {
    case 1:
      return (
        'Location permission was denied, and iOS will not ask again on its own. ' +
        'Fix: Settings > Privacy & Security > Location Services > Safari Websites > ' +
        'While Using the App. Also check Settings > Privacy & Security > Location ' +
        'Services is on at all. Then run the self-test again.'
      )
    case 2:
      return (
        `The position is unavailable: the device could not get a fix (${error.message}). ` +
        'Fix: step outside or near a window and retry. Indoors without wifi this often fails.'
      )
    case 3:
      return `Timed out waiting for a position fix (${error.message}). Fix: retry with a clearer view of the sky.`
    default:
      return `Geolocation failed with code ${error.code}: ${error.message}`
  }
}
