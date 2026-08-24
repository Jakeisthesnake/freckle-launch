/**
 * Build-time constants, in one place.
 *
 * These are substituted by Vite's `define`, which is a COMPILE-TIME textual
 * replacement of the identifier. Reading them via `globalThis['__BUILD_ID__']`
 * silently yields undefined, because nothing ever assigns them at runtime.
 *
 * That distinction is not academic: it shipped once. With `buildId` null, the
 * service-worker check skipped its stale-cache comparison entirely and reported
 * a pass, which is precisely the silent failure the check exists to prevent.
 * Referencing the identifiers directly, in one module, is what keeps that
 * honest. `vitest.config.ts` defines the same constants so tests see real
 * values too.
 */
export const BUILD_ID: string = __BUILD_ID__
export const APP_VERSION: string = __APP_VERSION__
