import { useState } from 'react'
import { getChecks, runChecks } from '../selftest'
import type { CheckRunResult } from '../selftest/types'
import { harness } from '../app/harness'

type Phase = 'idle' | 'running' | 'done'

const GLYPH: Record<string, string> = { pass: 'PASS', fail: 'FAIL', skip: 'SKIP' }

/**
 * Runs the registered checks and fills the rows in live.
 *
 * The run is started from a tap because camera and geolocation raise iOS
 * permission sheets, and iOS only allows those from inside a user gesture.
 */
export function SelfTestScreen() {
  const [phase, setPhase] = useState<Phase>('idle')
  const [results, setResults] = useState<CheckRunResult[]>([])
  const [runningId, setRunningId] = useState<string | null>(null)

  const checks = getChecks()

  async function start() {
    setPhase('running')
    setResults([])
    const done: CheckRunResult[] = []
    setRunningId(checks[0]?.id ?? null)

    const run = await runChecks({
      onResult: (r) => {
        done.push(r)
        setResults([...done])
        setRunningId(checks[done.length]?.id ?? null)
      },
    })

    setRunningId(null)
    setPhase('done')
    harness.setLastRun(run)

    // A run with failures is worth having on the laptop without anyone asking.
    if (run.counts.fail > 0) {
      void harness.sendReport('self-test', null, location.hash)
    }
  }

  const byId = new Map(results.map((r) => [r.id, r]))

  return (
    <main className="stack">
      <h1>Self-test</h1>

      {phase === 'idle' && (
        <div className="card">
          <p className="small dim" style={{ marginTop: 0 }}>
            {checks.length} checks registered. Two of them ask for camera and location
            permission, so iOS will show a prompt for each. Answering Allow is part of
            the test.
          </p>
          <button className="primary" onClick={start}>Run self-test</button>
        </div>
      )}

      {phase === 'running' && (
        <button className="primary" disabled>
          <span className="row" style={{ justifyContent: 'center' }}>
            <span className="spinner" /> Running...
          </span>
        </button>
      )}

      {phase === 'done' && (
        <>
          <div className="card">
            <div className="spread">
              <strong>
                {results.filter((r) => r.status === 'pass').length}/{results.length} passed
              </strong>
              <span className={`status ${results.some((r) => r.status === 'fail') ? 'fail' : 'pass'}`}>
                {results.some((r) => r.status === 'fail') ? 'FAILURES' : 'ALL GREEN'}
              </span>
            </div>
          </div>
          <button className="primary" onClick={start}>Run again</button>
        </>
      )}

      <div className="card" aria-live="polite">
        {checks.map((check) => {
          const result = byId.get(check.id)
          const running = runningId === check.id
          return (
            <div className="check-row" key={check.id}>
              <div className="spread">
                <span>{check.label}</span>
                {running ? (
                  <span className="row"><span className="spinner" /><span className="status running">RUNNING</span></span>
                ) : result ? (
                  <span className={`status ${result.status}`}>
                    {GLYPH[result.status]} {result.durationMs}ms
                  </span>
                ) : (
                  <span className="status skip">WAITING</span>
                )}
              </div>
              {result?.detail && <div className="check-detail">{result.detail}</div>}
            </div>
          )
        })}
      </div>
    </main>
  )
}
