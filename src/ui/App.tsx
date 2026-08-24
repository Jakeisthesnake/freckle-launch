import { Component, useCallback, useEffect, useState, type ReactNode } from 'react'
import { useRoute, type Route } from './router'
import { HomeScreen } from './HomeScreen'
import { SelfTestScreen } from './SelfTestScreen'
import { DiagnosticsScreen } from './DiagnosticsScreen'
import { ReportSheet } from './ReportSheet'
import { harness } from '../app/harness'
import { downloadJson } from './download'

/**
 * Catches a render crash and offers a way out.
 *
 * In standalone mode there is no address bar and no reload button, so an
 * uncaught render error leaves a white screen the user cannot escape and cannot
 * report from. This turns that into a screen with the error, an Export button,
 * and a reload.
 */
class ErrorBoundary extends Component<
  { children: ReactNode },
  { error: Error | null }
> {
  state: { error: Error | null } = { error: null }

  static getDerivedStateFromError(error: Error) {
    return { error }
  }

  componentDidCatch(error: Error, info: { componentStack?: string | null }) {
    harness.recorder.record({
      level: 'error',
      type: 'react-error-boundary',
      message: error.message,
      ...(error.stack ? { stack: error.stack } : {}),
      ...(info.componentStack ? { data: { componentStack: info.componentStack } } : {}),
    })
  }

  render() {
    if (!this.state.error) return this.props.children
    return (
      <main className="stack">
        <h1>Something broke.</h1>
        <div className="card">
          <p className="small dim">The screen failed to render. The error is recorded.</p>
          <p className="mono" style={{ color: 'var(--fail)', wordBreak: 'break-word' }}>
            {this.state.error.message}
          </p>
        </div>
        <button
          className="primary"
          onClick={() => {
            void harness
              .exportReport('render crash: ' + this.state.error?.message, location.hash)
              .then(({ filename, body }) => downloadJson(filename, body))
          }}
        >
          Export the report
        </button>
        <button onClick={() => location.reload()}>Reload the app</button>
      </main>
    )
  }
}

const TABS: { route: Route; label: string }[] = [
  { route: '#/', label: 'Home' },
  { route: '#/self-test', label: 'Self-test' },
  { route: '#/diagnostics', label: 'Diagnostics' },
]

export function App() {
  const [route, go] = useRoute()
  const [sheetOpen, setSheetOpen] = useState(false)
  const [, force] = useState(0)

  // Re-render when harness state changes (deliveries, queue depth, last run).
  useEffect(() => harness.subscribe(() => force((n) => n + 1)), [])

  const openSheet = useCallback(() => setSheetOpen(true), [])

  return (
    <ErrorBoundary>
      <nav className="tabs" aria-label="Sections">
        {TABS.map((t) => (
          <button
            key={t.route}
            onClick={() => go(t.route)}
            aria-current={route === t.route ? 'page' : undefined}
          >
            {t.label}
          </button>
        ))}
      </nav>

      {route === '#/' && <HomeScreen onNavigate={go} />}
      {route === '#/self-test' && <SelfTestScreen />}
      {route === '#/diagnostics' && <DiagnosticsScreen />}

      <button className="report-fab" onClick={openSheet}>
        Something looks wrong
      </button>

      {sheetOpen && <ReportSheet route={route} onClose={() => setSheetOpen(false)} />}
    </ErrorBoundary>
  )
}
