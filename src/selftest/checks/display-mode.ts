import type { Check } from '../types'
import { detectDisplayMode } from '../../diagnostics/device'

export interface DisplayModeDeps {
  displayMode?: 'standalone' | 'browser'
}

/**
 * Reports standalone vs browser tab. Passes either way on purpose: running in a
 * tab is a legitimate state, not a failure. But the value is recorded, because
 * several iOS behaviours differ between the two and a log that omits it makes
 * those differences unexplainable.
 */
export function createDisplayModeCheck(deps: DisplayModeDeps = {}): Check {
  return {
    id: 'display-mode',
    label: 'Launch mode',
    feature: 'harness',
    run: () => {
      const displayMode = deps.displayMode ?? detectDisplayMode()
      return {
        status: 'pass',
        detail:
          displayMode === 'standalone'
            ? 'Running standalone, launched from the Home Screen icon.'
            : 'Running in a Safari tab. For the real thing use Share > Add to Home Screen, ' +
              'then launch from the icon: some iOS behaviour differs between the two.',
        data: { displayMode },
      }
    },
  }
}
