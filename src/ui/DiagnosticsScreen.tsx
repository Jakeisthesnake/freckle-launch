import { harness } from '../app/harness'
import { downloadJson } from './download'

const STATE_LABEL: Record<string, string> = {
  sent: 'SENT',
  queued: 'QUEUED',
  failed: 'FAILED',
}

/**
 * Where a report went.
 *
 * Every report carries its delivery state and, on success, the path the server
 * wrote. That path is what gets pasted into `bin/launch-fix`, so it is shown
 * rather than only logged.
 */
export function DiagnosticsScreen() {
  const deliveries = harness.getDeliveries()
  const queued = harness.getQueuedCount()
  const events = harness.recorder.snapshot()
  const dropped = harness.recorder.droppedCount()

  return (
    <main className="stack">
      <h1>Diagnostics</h1>

      <div className="card">
        <div className="spread">
          <div>
            <strong>Delivery</strong>
            <div className="small dim">
              {queued > 0 ? `${queued} waiting to send` : 'Nothing waiting'}
            </div>
          </div>
          <button onClick={() => void harness.transport.flush()} disabled={queued === 0}>
            Retry now
          </button>
        </div>
      </div>

      <div className="card">
        <div className="spread" style={{ marginBottom: 8 }}>
          <strong>Reports</strong>
          <button
            onClick={() => {
              void harness.exportReport(null, location.hash).then(({ filename, body }) =>
                downloadJson(filename, body),
              )
            }}
          >
            Export
          </button>
        </div>

        {deliveries.length === 0 ? (
          <p className="small dim" style={{ margin: 0 }}>
            No reports yet. Tap "Something looks wrong" on any screen and they appear here,
            along with where each one landed on the laptop.
          </p>
        ) : (
          deliveries.map((d) => (
            <div className="check-row" key={d.reportId + d.at}>
              <div className="spread">
                <span className="small mono">{d.reportId.slice(0, 8)}</span>
                <span className={`status ${d.state === 'sent' ? 'pass' : d.state === 'queued' ? 'running' : 'fail'}`}>
                  {STATE_LABEL[d.state]}
                </span>
              </div>
              {d.summary && <div className="check-detail">{d.summary}</div>}
              {d.path && <div className="check-detail mono" style={{ wordBreak: 'break-all' }}>{d.path}</div>}
              {d.reason && <div className="check-detail" style={{ color: 'var(--fail)' }}>{d.reason}</div>}
            </div>
          ))
        )}
      </div>

      <div className="card">
        <div className="spread" style={{ marginBottom: 8 }}>
          <strong>Events ({events.length})</strong>
          {dropped > 0 && <span className="chip bad">{dropped} dropped</span>}
        </div>
        {events.length === 0 ? (
          <p className="small dim" style={{ margin: 0 }}>
            Nothing recorded yet. Errors, unhandled rejections and self-test runs land here.
          </p>
        ) : (
          [...events].reverse().slice(0, 40).map((e) => (
            <div className="check-row" key={e.seq}>
              <div className="spread">
                <span className="small mono">#{e.seq} {e.type}</span>
                <span className={`status ${e.level === 'error' ? 'fail' : 'skip'}`}>
                  {e.level.toUpperCase()}
                </span>
              </div>
              <div className="check-detail" style={{ wordBreak: 'break-word' }}>{e.message}</div>
            </div>
          ))
        )}
      </div>
    </main>
  )
}
