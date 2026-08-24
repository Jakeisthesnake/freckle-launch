import { mkdirSync, readdirSync, writeFileSync, renameSync, unlinkSync } from 'node:fs'
import { dirname, join, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import Ajv, { type ValidateFunction } from 'ajv'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const schema = require('../docs/device-log.schema.json') as Record<string, unknown>

/** 5MB. Enforced before parsing, so an oversized body never becomes a 5MB string
 *  we then try to JSON.parse. */
export const MAX_BODY_BYTES = 5 * 1024 * 1024

export const SUPPORTED_SCHEMA_VERSION = 1

/** Closed enum. `kind` is part of the filename, so free text here is a path
 *  traversal vector, not a formatting nuisance. */
const KINDS = new Set(['user-report', 'self-test', 'error-batch', 'manual-export'])

const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

export interface HandleReportInput {
  contentType: string | undefined
  body: string
  logDir: string
  /** Injected in tests. */
  now?: Date
}

export interface HandleReportResult {
  status: number
  body: { ok: true; path: string } | { ok: false; error: string }
}

/** ISO-8601 with milliseconds and a zone, which is what `toISOString()` emits.
 *  Validated rather than declared: a log whose timestamps do not parse is a log
 *  a fix agent will mis-order. */
const ISO_DATE_TIME =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/

let validator: ValidateFunction | null = null
function getValidator(): ValidateFunction {
  if (!validator) {
    const ajv = new Ajv({ allErrors: true, strict: false })
    ajv.addFormat('date-time', {
      type: 'string',
      validate: (s: string) => ISO_DATE_TIME.test(s) && Number.isFinite(Date.parse(s)),
    })
    validator = ajv.compile(schema)
  }
  return validator
}

/** `2026-08-24T18:30:00.123Z` -> `2026-08-24T18-30-00.123Z` (shell-safe, still
 *  lexically sortable, which is what `bin/launch-fix:66` relies on). */
function fileSafeTimestamp(d: Date): string {
  return d.toISOString().replace(/:/g, '-')
}

function fail(status: number, error: string): HandleReportResult {
  return { status, body: { ok: false, error } }
}

/**
 * Validate and persist one device report.
 *
 * Split out of the Vite plugin so it can be tested against a real temp
 * directory with no server, no ports, and no browser.
 *
 * Security posture: this endpoint has no auth and listens on the LAN, and what
 * it writes is fed verbatim into an unattended agent prompt by
 * `bin/launch-fix` (:82, :116, :137). So it validates hard and refuses rather
 * than best-effort accepting. A malformed log that silently lands is worse than
 * no log, because a fix run will act on it.
 */
export async function handleReport(input: HandleReportInput): Promise<HandleReportResult> {
  const { contentType, body, logDir } = input
  const now = input.now ?? new Date()

  // 1. Content type. Requiring JSON forces a CORS preflight for any
  //    cross-origin caller, which we never answer with an allow header.
  if (!contentType || !contentType.toLowerCase().includes('application/json')) {
    return fail(415, `Expected content-type: application/json, got "${contentType ?? 'none'}".`)
  }

  // 2. Size, before parse.
  if (Buffer.byteLength(body, 'utf8') > MAX_BODY_BYTES) {
    return fail(413, `Report exceeds the ${MAX_BODY_BYTES}-byte limit.`)
  }

  // 3. Parse.
  let parsed: unknown
  try {
    parsed = JSON.parse(body)
  } catch (e) {
    return fail(400, `Body is not valid JSON: ${e instanceof Error ? e.message : String(e)}`)
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    return fail(400, 'Body must be a JSON object.')
  }
  const report = parsed as Record<string, unknown>

  // 4. Schema version, checked before the schema itself so a v2 client gets a
  //    message about versions rather than a wall of shape errors.
  if (report.schemaVersion !== SUPPORTED_SCHEMA_VERSION) {
    return fail(
      400,
      `Unsupported schemaVersion ${JSON.stringify(report.schemaVersion)}. ` +
        `This server understands schemaVersion ${SUPPORTED_SCHEMA_VERSION}. ` +
        `Update the server, or downgrade the client.`,
    )
  }

  // 5. Filename inputs, validated before anything touches a path.
  const kind = report.kind
  if (typeof kind !== 'string' || !KINDS.has(kind)) {
    return fail(400, `Invalid kind ${JSON.stringify(kind)}. Expected one of: ${[...KINDS].join(', ')}.`)
  }
  const reportId = report.reportId
  if (typeof reportId !== 'string' || !UUID_V4.test(reportId)) {
    return fail(400, `Invalid reportId ${JSON.stringify(reportId)}. Expected a v4 UUID.`)
  }

  // 6. Full schema validation.
  const validate = getValidator()
  if (!validate(report)) {
    const first = validate.errors?.[0]
    const where = first?.instancePath || '/'
    const what = first?.message ?? 'failed validation'
    const extra = first?.params && Object.keys(first.params).length
      ? ` (${JSON.stringify(first.params)})`
      : ''
    return fail(400, `Report failed schema validation at ${where}: ${what}${extra}`)
  }

  // 7. Stamp arrival. clockSkewMs is what lets a reader know whether the
  //    device's own event timestamps can be trusted against wall-clock.
  const createdAt = Date.parse(String(report.createdAt))
  const stamped = {
    ...report,
    receivedAt: now.toISOString(),
    ...(Number.isFinite(createdAt) ? { clockSkewMs: now.getTime() - createdAt } : {}),
  }

  // 8. Write. Every path component is server-derived or regex-validated above.
  try {
    mkdirSync(logDir, { recursive: true })

    // Idempotency: a retry after a lost response must not create a second file.
    const existing = readdirSync(logDir).find((f) => f.endsWith(`-${reportId}.json`))
    const filename = existing ?? `${fileSafeTimestamp(now)}-${kind}-${reportId}.json`

    const target = resolve(logDir, filename)
    const root = resolve(logDir)
    if (target !== root && !target.startsWith(root + sep)) {
      return fail(400, 'Refusing to write outside the log directory.')
    }

    // Write-then-rename, so a reader (or bin/launch-fix) never sees a partial file.
    const tmp = `${target}.tmp`
    writeFileSync(tmp, JSON.stringify(stamped, null, 2), 'utf8')
    try {
      renameSync(tmp, target)
    } catch (e) {
      try { unlinkSync(tmp) } catch { /* best effort */ }
      throw e
    }

    return { status: 200, body: { ok: true, path: target } }
  } catch (e) {
    return fail(
      500,
      `Could not write the report: ${e instanceof Error ? e.message : String(e)}`,
    )
  }
}

/** Default log directory: `.gstack/device-logs/` at the repo root. */
export function defaultLogDir(): string {
  const here = dirname(fileURLToPath(import.meta.url))
  return join(here, '..', '.gstack', 'device-logs')
}
