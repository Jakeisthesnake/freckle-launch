# Adding a self-test check

Every queue feature registers at least one check that runs against the real
phone. A feature that registers no check is not done.

This is the API every later run depends on, so it is small and it is not going
to change.

## The whole API

```ts
import { registerCheck } from '../selftest'

registerCheck({
  id: 'sun-grid-cells',        // stable, kebab-case, unique across all features
  label: 'Sun grid holds cells',  // shown on the Self-test screen
  feature: 'sun-map',          // which queue item owns it
  timeoutMs: 10_000,           // optional, default 10s
  requiresGesture: false,      // true if it raises an iOS permission prompt
  async run(ctx) {
    const grid = await loadGrid()
    if (grid.cells.length === 0) {
      return {
        status: 'fail',
        detail: 'The grid loaded but held zero cells. Fix: re-run the capture from the Sun map screen.',
        data: { cells: 0 },
      }
    }
    ctx.log('grid loaded', { cells: grid.cells.length })
    return {
      status: 'pass',
      detail: `${grid.cells.length} cells.`,
      data: { cells: grid.cells.length },
    }
  },
})
```

Then import your module from `src/selftest/index.ts` inside
`registerBuiltinChecks()` so it registers at startup.

## The contract

**`id`** must be kebab-case and unique. `registerCheck` throws on a duplicate
and names the offender. That is deliberate: a silently-replaced check is a check
that never runs and never tells you.

**`run` never needs to catch its own errors.** A throw, a rejection, or a
promise that never settles all become a `fail` result with the error attached,
and the rest of the run continues. The runner owns the timeout and races it
itself, so `ctx.signal` is advisory — honour it to fail faster, but ignoring it
cannot hang the run.

**`status`** is `pass`, `fail`, or `skip`. Use `skip` when the check does not
apply on this device, not when it failed.

**`detail`** is the field a human reads first, and on failure it goes in a log
that an agent will act on. Write it as problem, cause, fix:

> `"Camera permission was denied, and iOS will not ask again on its own. Fix, in a Safari tab: aA button > Website Settings > Camera > Allow, then re-run."`

not

> `"Camera check failed"`

**`data`** is copied verbatim into the device log under
`selfTest.results[].data`. Put numbers there that a future run can compare.

**`requiresGesture: true`** for anything that raises a permission prompt. iOS
only allows those from inside a user gesture, and the self-test screen already
runs from a tap.

## Making it testable on the laptop

Anything touching hardware, the network, or a paid API needs a fake the test
lane can use. The pattern the built-in checks follow is a factory with injected
dependencies, defaulting to the real ones:

```ts
export interface SunGridDeps {
  loadGrid?: () => Promise<Grid>
}

export function createSunGridCheck(deps: SunGridDeps = {}): Check {
  const loadGrid = deps.loadGrid ?? realLoadGrid
  return { id: 'sun-grid-cells', /* ... */ }
}
```

Production calls `createSunGridCheck()`. Tests call
`createSunGridCheck({ loadGrid: async () => fakeGrid })`. See
`src/selftest/checks/camera-frame.ts` for the real version of this, and
`tests/checks.test.ts` for both the pass path and the failure path.

Write the failure test first and watch it fail. A check that passes against an
empty implementation launders confidence.

## Ordering

Checks run **sequentially, in registration order**. Sequential is not an
oversight: several checks raise iOS permission sheets, and iOS shows those one
at a time. Running them in parallel produces a queue of modal prompts and
timeouts on whichever ones lost the race.

Register cheap, explanatory checks before expensive ones. `secure-context` runs
first because when it fails it explains why camera, geolocation, service worker
and cache all failed too — one actionable failure instead of six mysteries.

## Running one check

```ts
import { runChecks } from './selftest'
await runChecks({ ids: ['sun-grid-cells'] })
```

Useful from a fix run that wants to confirm one thing without walking the user
through every permission prompt again.
