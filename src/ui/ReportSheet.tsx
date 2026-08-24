import { useEffect, useRef, useState } from 'react'
import { harness } from '../app/harness'
import { downloadJson } from './download'
import { MAX_NOTE } from '../diagnostics/sanitize'
import type { DeliveryResult } from '../diagnostics/transport'

type Phase = 'editing' | 'sending' | 'done'

/**
 * The "something looks wrong" sheet.
 *
 * Two things it deliberately does. It lists what will be attached before you
 * send, so nobody has to wonder what they just handed over. And it reports the
 * real delivery outcome, including the server path on success and the reason on
 * failure, because a button that says "Sent" when nothing arrived is the exact
 * failure this whole harness exists to make impossible.
 */
export function ReportSheet({ route, onClose }: { route: string; onClose: () => void }) {
  const [note, setNote] = useState('')
  const [phase, setPhase] = useState<Phase>('editing')
  const [result, setResult] = useState<DeliveryResult | null>(null)
  const textarea = useRef<HTMLTextAreaElement>(null)

  useEffect(() => {
    textarea.current?.focus()
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    globalThis.addEventListener('keydown', onKey)
    return () => globalThis.removeEventListener('keydown', onKey)
  }, [onClose])

  const lastRun = harness.getLastRun()

  async function send() {
    setPhase('sending')
    const r = await harness.sendReport('user-report', note, route)
    setResult(r)
    setPhase('done')
  }

  async function exportFile() {
    const { filename, body } = await harness.exportReport(note, route)
    downloadJson(filename, body)
  }

  return (
    <div
      className="sheet-backdrop"
      onClick={(e) => { if (e.target === e.currentTarget) onClose() }}
    >
      <div className="sheet stack" role="dialog" aria-modal="true" aria-label="Report a problem">
        <div className="spread">
          <h2>Something looks wrong</h2>
          <button onClick={onClose} aria-label="Close">Close</button>
        </div>

        {phase !== 'done' && (
          <>
            <label htmlFor="note" className="small dim">
              What happened? Anything you type is attached verbatim.
            </label>
            <textarea
              id="note"
              ref={textarea}
              rows={4}
              maxLength={MAX_NOTE}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="e.g. tapped Run self-test and the camera row spun forever"
            />
            <div className="small dim">{note.length}/{MAX_NOTE}</div>

            <div className="card" style={{ marginBottom: 0 }}>
              <strong className="small">Also attached</strong>
              <ul className="small dim" style={{ margin: '6px 0 0', paddingLeft: 18 }}>
                <li>device and iOS version, screen size, launch mode</li>
                <li>
                  {lastRun
                    ? `the last self-test run (${lastRun.counts.pass} pass, ${lastRun.counts.fail} fail)`
                    : 'no self-test run yet'}
                </li>
                <li>
                  {harness.recorder.snapshot().length} recorded
                  {harness.recorder.snapshot().length === 1 ? " event" : " events"}, errors first
                </li>
                <li>current screen ({route})</li>
              </ul>
            </div>

            <button className="primary" onClick={send} disabled={phase === 'sending'}>
              {phase === 'sending'
                ? <span className="row" style={{ justifyContent: 'center' }}><span className="spinner" /> Sending...</span>
                : 'Send to the laptop'}
            </button>
            <button onClick={exportFile}>Export instead</button>
          </>
        )}

        {phase === 'done' && result && (
          <>
            {result.state === 'sent' && (
              <div className="card">
                <div className="status pass">SENT</div>
                <p className="small dim" style={{ marginBottom: 4 }}>Saved on the laptop as</p>
                <p className="mono small" style={{ wordBreak: 'break-all', margin: 0 }}>{result.path}</p>
                <p className="small dim" style={{ marginBottom: 0 }}>
                  Start a fix run with: bin/launch-fix
                </p>
              </div>
            )}

            {result.state === 'queued' && (
              <div className="card">
                <div className="status running">QUEUED</div>
                <p className="small" style={{ marginBottom: 4 }}>
                  The laptop could not be reached, so this is saved on the device and will
                  send itself when the connection comes back.
                </p>
                <p className="small dim mono" style={{ margin: 0 }}>{result.reason}</p>
              </div>
            )}

            {result.state === 'failed' && (
              <div className="card">
                <div className="status fail">REJECTED</div>
                <p className="small" style={{ marginBottom: 4 }}>
                  The server refused this report, so it was not saved and retrying will not
                  help. Export it instead.
                </p>
                <p className="small dim mono" style={{ margin: 0 }}>{result.reason}</p>
              </div>
            )}

            {result.state !== 'sent' && (
              <button className="primary" onClick={exportFile}>Export the file</button>
            )}
            <button onClick={onClose}>Done</button>
          </>
        )}
      </div>
    </div>
  )
}
