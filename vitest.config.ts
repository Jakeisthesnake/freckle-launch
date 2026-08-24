import { defineConfig } from 'vitest/config'

// Deliberately separate from vite.config.ts: the app config imports the dev-server
// plugin and the cert reader, and the test lane has no business loading either.
export default defineConfig({
  // Same compile-time constants the app build injects, so src/build-info.ts
  // resolves under test exactly as it does in a real bundle.
  define: {
    __BUILD_ID__: JSON.stringify('test-build'),
    __APP_VERSION__: JSON.stringify('0.0.0-test'),
  },
  test: {
    environment: 'happy-dom',
    globals: true,
    include: ['tests/**/*.test.ts', 'tests/**/*.test.tsx'],
    setupFiles: ['tests/setup.ts'],
  },
})
