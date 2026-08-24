import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { deviceLogsPlugin } from './server/vite-plugin-device-logs'
import { readCertPair } from './server/certs'

// One build id per build. It names the service-worker cache and lands in every
// device log, so a log can prove which bundle the phone was actually running.
const BUILD_ID = process.env.FRECKLE_BUILD_ID ?? Date.now().toString(36)

const https = readCertPair()

export default defineConfig({
  plugins: [react(), deviceLogsPlugin()],
  define: {
    __BUILD_ID__: JSON.stringify(BUILD_ID),
    __APP_VERSION__: JSON.stringify(process.env.npm_package_version ?? '0.0.0'),
  },
  server: { host: true, port: 5173, strictPort: true, https },
  preview: { host: true, port: 5173, strictPort: true, https },
  build: { target: 'es2020', sourcemap: true },
})
