/**
 * The self-test registration API.
 *
 * Every feature in the queue registers its own checks here. A feature that
 * registers no check is not done. See docs/SELF-TEST.md for a worked example.
 */

export interface CheckContext {
  /** Aborted when the check's `timeoutMs` elapses. Advisory: the runner races
   *  its own timer regardless, so a check that ignores this is still bounded. */
  readonly signal: AbortSignal
  /** Free-form breadcrumbs. They land in the check's `data.log` in the report. */
  log(message: string, data?: unknown): void
}

export type CheckStatus = 'pass' | 'fail' | 'skip'

export interface CheckResult {
  status: CheckStatus
  /** One line a human reads first. On failure, say what to DO, not just what broke. */
  detail?: string
  /** Structured payload; copied verbatim into the device log. */
  data?: Record<string, unknown>
}

export interface Check {
  /** Stable kebab-case id. This is the key the log is indexed by, so renaming
   *  one breaks history. Choose it once. */
  id: string
  /** Shown on screen. */
  label: string
  /** Which feature owns it: 'harness' now, 'sun-map' later. */
  feature: string
  /** Runner-enforced upper bound. Default 10_000. */
  timeoutMs?: number
  /** True for checks that trigger an iOS permission prompt. Those only work
   *  from inside a user gesture, so the UI must run them from a tap. */
  requiresGesture?: boolean
  run(ctx: CheckContext): Promise<CheckResult> | CheckResult
}

export interface SerializedError {
  name: string
  message: string
  stack?: string
}

export interface CheckRunResult {
  id: string
  label: string
  feature: string
  status: CheckStatus
  durationMs: number
  detail?: string
  data?: Record<string, unknown>
  error?: SerializedError
}

export interface SelfTestRun {
  startedAt: string
  finishedAt: string
  durationMs: number
  counts: { pass: number; fail: number; skip: number }
  results: CheckRunResult[]
}

export interface RunOptions {
  /** Run only these ids, in registration order. Used by a fix run re-running one check. */
  ids?: readonly string[]
  /** Called as each check settles, so the UI can fill rows in live. */
  onResult?(result: CheckRunResult): void
}
