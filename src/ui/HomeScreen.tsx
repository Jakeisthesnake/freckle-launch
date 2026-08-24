import { useEffect, useState } from 'react'
import { harness } from '../app/harness'
import { collectDeviceInfo } from '../diagnostics/device'
import type { Route } from './router'
import type { DeviceInfo } from '../diagnostics/types'

/**
 * What the user sees first.
 *
 * Three facts, one action. The three facts are the ones that predict every
 * downstream failure: is this the Home Screen app, is it a secure context, is
 * the network up. If those are wrong, nothing else on the phone will work and
 * knowing it here saves a self-test run.
 */
export function HomeScreen({ onNavigate }: { onNavigate: (r: Route) => void }) {
  const [device, setDevice] = useState<DeviceInfo | null>(null)
  const [online, setOnline] = useState(navigator.onLine !== false)

  useEffect(() => {
    setDevice(collectDeviceInfo())
    const update = () => setOnline(navigator.onLine !== false)
    globalThis.addEventListener('online', update)
    globalThis.addEventListener('offline', update)
    return () => {
      globalThis.removeEventListener('online', update)
      globalThis.removeEventListener('offline', update)
    }
  }, [])

  const lastRun = harness.getLastRun()
  const queued = harness.getQueuedCount()

  return (
    <main className="stack">
      <div className="spread">
        <h1>freckle harness</h1>
        <span className="chip mono">v{__APP_VERSION__}</span>
      </div>

      <div className="card">
        <div className="row" style={{ flexWrap: 'wrap', gap: 8 }}>
          <span className={`chip ${device?.displayMode === 'standalone' ? 'good' : ''}`}>
            {device?.displayMode === 'standalone' ? 'Home Screen' : 'Safari tab'}
          </span>
          <span className={`chip ${device?.secureContext ? 'good' : 'bad'}`}>
            {device?.secureContext ? 'Secure' : 'NOT secure'}
          </span>
          <span className={`chip ${online ? 'good' : 'bad'}`}>
            {online ? 'Online' : 'Offline'}
          </span>
        </div>
        <p className="small dim" style={{ marginBottom: 0, marginTop: 10 }}>
          {device
            ? [device.modelHint, device.osVersion ? `iOS ${device.osVersion}` : null,
               `${device.screen.width}x${device.screen.height} @${device.screen.dpr}x`]
                .filter(Boolean).join(' . ')
            : 'reading device...'}
        </p>
        {!device?.secureContext && (
          <p className="small" style={{ color: 'var(--fail)', marginBottom: 0 }}>
            This page is not a secure context, so iOS is hiding the camera and location
            APIs. Open the https:// URL that "npm run phone" printed.
          </p>
        )}
      </div>

      <button className="primary" onClick={() => onNavigate('#/self-test')}>
        Run self-test
      </button>

      <p className="small dim" style={{ textAlign: 'center', margin: 0 }}>
        {lastRun
          ? `Last run: ${lastRun.counts.pass}/${lastRun.results.length} passed`
          : 'Never run on this device yet.'}
      </p>

      <div className="card">
        <div className="spread">
          <div>
            <strong>Diagnostics</strong>
            <div className="small dim">
              {queued > 0 ? `${queued} report${queued === 1 ? '' : 's'} waiting to send` : 'Reports and events'}
            </div>
          </div>
          <button onClick={() => onNavigate('#/diagnostics')}>Open</button>
        </div>
      </div>
    </main>
  )
}
