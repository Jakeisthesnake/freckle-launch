import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './ui/App'
import { harness } from './app/harness'
import { registerBuiltinChecks } from './selftest'
import { registerServiceWorker } from './sw-register'
import './ui/theme.css'

/*
 * Order matters here.
 *
 * The recorder is installed before React mounts so that a crash during the very
 * first render is still captured and still reportable. Registering the checks
 * before mount means the self-test screen can list them without a loading state.
 */
void harness.start()
registerBuiltinChecks()

const root = document.getElementById('root')
if (!root) throw new Error('#root is missing from index.html')

createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
)

void registerServiceWorker()
