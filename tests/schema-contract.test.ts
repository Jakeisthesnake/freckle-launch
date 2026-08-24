import { describe, it, expect } from 'vitest'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, readdirSync, readFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import Ajv from 'ajv'
import { handleReport } from '../server/log-receiver'
import { buildReport, serializeReport } from '../src/diagnostics/report'
import { Recorder } from '../src/diagnostics/recorder'
import { runChecks, registerCheck, resetRegistry } from '../src/selftest/registry'
import { createSecureContextCheck } from '../src/selftest/checks/secure-context'
import { createDisplayModeCheck } from '../src/selftest/checks/display-mode'
import { createDeviceInfoCheck } from '../src/selftest/checks/device-info'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const schema = JSON.parse(
  readFileSync(join(ROOT, 'docs', 'device-log.schema.json'), 'utf8'),
) as Record<string, unknown>

const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/

function validator() {
  const ajv = new Ajv({ allErrors: true, strict: false })
  ajv.addFormat('date-time', { type: 'string', validate: (s: string) => ISO.test(s) })
  return ajv.compile(schema)
}

/**
 * The contract that keeps the client and the server from drifting apart.
 *
 * `buildReport` and `handleReport` are written independently; nothing but this
 * test forces the shape the app produces to be the shape the server accepts.
 * Without it, the first sign of drift would be a 400 on the phone.
 */
describe('device log schema contract', () => {
  it('a report the app builds validates against the published schema', async () => {
    resetRegistry()
    registerCheck(createSecureContextCheck({ isSecureContext: true, protocol: 'https:' }))
    registerCheck(createDisplayModeCheck({ displayMode: 'standalone' }))
    registerCheck(createDeviceInfoCheck())
    const selfTest = await runChecks()

    const recorder = new Recorder({ capacity: 10 })
    recorder.record({ level: 'error', type: 'onerror', message: 'boom', stack: 'at x' })

    const report = buildReport({
      kind: 'user-report',
      note: 'typed by a human',
      route: '#/self-test',
      selfTest,
      recorder,
    })

    const validate = validator()
    const valid = validate(JSON.parse(serializeReport(report)))
    if (!valid) console.error(validate.errors)
    expect(valid).toBe(true)
  })

  it('the server accepts what the app builds, end to end', async () => {
    resetRegistry()
    registerCheck(createSecureContextCheck({ isSecureContext: true, protocol: 'https:' }))
    const selfTest = await runChecks()
    const report = buildReport({
      kind: 'self-test', route: '#/self-test', selfTest,
      recorder: new Recorder({ capacity: 4 }),
    })

    const dir = mkdtempSync(join(tmpdir(), 'freckle-contract-'))
    try {
      const res = await handleReport({
        contentType: 'application/json',
        body: serializeReport(report),
        logDir: dir,
      })
      expect(res.status).toBe(200)

      // And what the server wrote is itself schema-valid, including its stamps.
      const written = JSON.parse(readFileSync(join(dir, readdirSync(dir)[0]!), 'utf8'))
      const validate = validator()
      const valid = validate(written)
      if (!valid) console.error(validate.errors)
      expect(valid).toBe(true)
      expect(written.receivedAt).toMatch(ISO)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('every schema field the docs promise is actually documented', () => {
    const doc = readFileSync(join(ROOT, 'docs', 'DEVICE-LOG.md'), 'utf8')
    const props = Object.keys(
      (schema as { properties: Record<string, unknown> }).properties,
    )
    const undocumented = props.filter((p) => !doc.includes(`\`${p}\``))
    expect(undocumented).toEqual([])
  })
})

/**
 * The other half of the loop. A log this repo writes has to be a log
 * `bin/launch-fix` can pick up and turn into a run, or the harness produces
 * files nobody consumes.
 */
describe('bin/launch-fix consumes a generated log', () => {
  it('finds the newest log and builds a prompt containing it', () => {
    const logDir = join(ROOT, '.gstack', 'device-logs')
    if (!existsSync(logDir) || readdirSync(logDir).length === 0) {
      // Nothing to consume in a fresh clone; the receiver tests already cover
      // writing, and fabricating a fixture in the real log directory would
      // pollute what bin/launch-fix reads. Say so rather than returning
      // silently: a test that quietly passes without asserting is worse than
      // one that announces it did nothing.
      console.warn('[skip] no device logs on disk - launch-fix consumption not exercised')
      return
    }
    const out = execFileSync('bin/launch-fix', ['--dry-run'], {
      cwd: ROOT, encoding: 'utf8',
    })
    expect(out).toContain('device logs :')
    expect(out).toContain('--- DEVICE LOG:')
    expect(out).toContain('"schemaVersion": 1')
  })
})

/*
 * Regression: a check that throws with a very deep stack used to produce a
 * report the server rejected outright. Ajv enforces the schema's maxLength by
 * REJECTING, not truncating, and transport.ts treats 4xx as permanent and does
 * not queue it. Net effect: the log is destroyed exactly when something went
 * badly wrong, which is the one case the harness exists for.
 */
describe('oversized check output cannot destroy a report', () => {
  it('still validates when a check throws with a huge message and stack', async () => {
    resetRegistry()
    const boom = new Error('E'.repeat(20_000))
    boom.stack = 'S'.repeat(50_000)
    registerCheck({
      id: 'explodes', label: 'Explodes', feature: 'harness',
      run: () => { throw boom },
    })
    const selfTest = await runChecks()
    expect(selfTest.results[0]!.status).toBe('fail')

    const report = buildReport({
      kind: 'self-test', route: '#/', selfTest,
      recorder: new Recorder({ capacity: 4 }),
    })

    const validate = validator()
    const valid = validate(JSON.parse(serializeReport(report)))
    if (!valid) console.error(validate.errors)
    expect(valid).toBe(true)
  })

  it('the server accepts that report rather than 400-ing it away', async () => {
    resetRegistry()
    registerCheck({
      id: 'explodes-2', label: 'Explodes', feature: 'harness',
      run: () => { throw Object.assign(new Error('x'.repeat(9000)), { stack: 'y'.repeat(30_000) }) },
    })
    const selfTest = await runChecks()
    const report = buildReport({
      kind: 'self-test', route: '#/', selfTest,
      recorder: new Recorder({ capacity: 4 }),
    })
    const dir = mkdtempSync(join(tmpdir(), 'freckle-huge-'))
    try {
      const res = await handleReport({
        contentType: 'application/json',
        body: serializeReport(report),
        logDir: dir,
      })
      expect(res.status).toBe(200)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
