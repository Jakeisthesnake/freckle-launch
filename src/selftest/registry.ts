import type {
  Check,
  CheckContext,
  CheckResult,
  CheckRunResult,
  RunOptions,
  SelfTestRun,
  SerializedError,
} from './types'

export type * from './types'

const DEFAULT_TIMEOUT_MS = 10_000

// Mirror docs/device-log.schema.json. Exceeding these makes the server reject
// the whole report, so they are enforced here rather than hoped for.
const MAX_ERROR_NAME = 200
const MAX_ERROR_MESSAGE = 4000
const MAX_ERROR_STACK = 8000
const MAX_DETAIL = 2000
const ID_PATTERN = /^[a-z0-9]+(-[a-z0-9]+)*$/

const checks = new Map<string, Check>()

/**
 * Register a check. Throws on a duplicate id rather than silently replacing:
 * a silently-dropped check is a check that never runs and never tells you.
 */
export function registerCheck(check: Check): void {
  if (!ID_PATTERN.test(check.id)) {
    throw new Error(
      `Self-test check id "${check.id}" is invalid. Ids must be kebab-case ` +
        `([a-z0-9] separated by single hyphens) because the id is used as a key ` +
        `in the device log.`,
    )
  }
  const existing = checks.get(check.id)
  if (existing) {
    throw new Error(
      `Self-test check id "${check.id}" is already registered by feature ` +
        `"${existing.feature}". Ids must be unique across features.`,
    )
  }
  checks.set(check.id, check)
}

export function getChecks(): readonly Check[] {
  return [...checks.values()]
}

/** Test-only. Production code registers once at startup and never resets. */
export function resetRegistry(): void {
  checks.clear()
}

/**
 * Serialize a thrown value inside the limits the log schema enforces.
 *
 * Truncation is not tidiness. Ajv enforces the schema's maxLength by REJECTING
 * the document, and transport.ts treats a 4xx as permanent and does not queue
 * it. So an untruncated 50KB stack does not produce a big log, it produces no
 * log at all, in the one situation the harness exists for. Cap here, at the
 * source, and say so in the text rather than silently losing the tail.
 */
function serializeError(e: unknown): SerializedError {
  if (e instanceof Error) {
    return {
      name: cap(e.name, MAX_ERROR_NAME),
      message: cap(e.message, MAX_ERROR_MESSAGE),
      ...(e.stack ? { stack: cap(e.stack, MAX_ERROR_STACK) } : {}),
    }
  }
  return { name: 'NonError', message: cap(String(e), MAX_ERROR_MESSAGE) }
}

function cap(value: string, max: number): string {
  if (value.length <= max) return value
  const suffix = `... [truncated ${value.length - max} chars]`
  return value.slice(0, Math.max(0, max - suffix.length)) + suffix
}

/**
 * Run one check with a runner-owned timeout.
 *
 * The timer lives here, not in the check, because the failure this guards
 * against is a check that never settles at all — iOS `getCurrentPosition` can
 * neither resolve nor reject when the permission state is odd. A check that
 * honours `ctx.signal` fails faster; one that ignores it still cannot hang the run.
 */
async function runOne(check: Check): Promise<CheckRunResult> {
  const timeoutMs = check.timeoutMs ?? DEFAULT_TIMEOUT_MS
  const controller = new AbortController()
  const logs: unknown[] = []
  const ctx: CheckContext = {
    signal: controller.signal,
    log: (message, data) => logs.push(data === undefined ? message : { message, data }),
  }

  const started = performance.now()
  let timer: ReturnType<typeof setTimeout> | undefined

  const timeout = new Promise<CheckRunResult>((resolve) => {
    timer = setTimeout(() => {
      controller.abort()
      resolve({
        id: check.id,
        label: check.label,
        feature: check.feature,
        status: 'fail',
        durationMs: Math.round(performance.now() - started),
        detail: `Check timed out after ${timeoutMs}ms without finishing.`,
      })
    }, timeoutMs)
  })

  const work = (async (): Promise<CheckRunResult> => {
    try {
      const result: CheckResult = await check.run(ctx)
      return {
        id: check.id,
        label: check.label,
        feature: check.feature,
        status: result.status,
        durationMs: Math.round(performance.now() - started),
        ...(result.detail !== undefined ? { detail: cap(result.detail, MAX_DETAIL) } : {}),
        ...(result.data || logs.length
          ? { data: { ...(result.data ?? {}), ...(logs.length ? { log: logs } : {}) } }
          : {}),
      }
    } catch (e) {
      return {
        id: check.id,
        label: check.label,
        feature: check.feature,
        status: 'fail',
        durationMs: Math.round(performance.now() - started),
        detail: cap(`Check threw: ${e instanceof Error ? e.message : String(e)}`, MAX_DETAIL),
        error: serializeError(e),
        ...(logs.length ? { data: { log: logs } } : {}),
      }
    }
  })()

  try {
    return await Promise.race([work, timeout])
  } finally {
    if (timer !== undefined) clearTimeout(timer)
  }
}

/**
 * Run checks in registration order, sequentially.
 *
 * Sequential on purpose: several checks raise iOS permission sheets, and iOS
 * shows those one at a time. Running them in parallel produces a queue of
 * modal prompts and timeouts on whichever ones lost the race.
 */
export async function runChecks(options: RunOptions = {}): Promise<SelfTestRun> {
  const selected = options.ids
    ? [...checks.values()].filter((c) => options.ids!.includes(c.id))
    : [...checks.values()]

  const startedAt = new Date().toISOString()
  const started = performance.now()
  const results: CheckRunResult[] = []

  for (const check of selected) {
    const result = await runOne(check)
    results.push(result)
    options.onResult?.(result)
  }

  const counts = { pass: 0, fail: 0, skip: 0 }
  for (const r of results) counts[r.status] += 1

  return {
    startedAt,
    finishedAt: new Date().toISOString(),
    durationMs: Math.round(performance.now() - started),
    counts,
    results,
  }
}
