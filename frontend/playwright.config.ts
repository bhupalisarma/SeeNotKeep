import { defineConfig, devices } from '@playwright/test';

/**
 * Dev-only browser tests (npm run test:e2e). Not part of `npm test`.
 * Builds the app against a fake API origin; each test intercepts that origin with an in-memory
 * mock backend (e2e/mockApi.ts), so no backend or database is needed.
 */
export default defineConfig({
  testDir: './e2e',
  timeout: 60_000,
  fullyParallel: true,
  reporter: [['list']],
  use: {
    baseURL: 'http://localhost:4173',
    ...devices['Desktop Chrome'],
  },
  webServer: {
    command: 'vite build --outDir e2e/.dist --emptyOutDir && vite preview --outDir e2e/.dist --port 4173 --strictPort',
    url: 'http://localhost:4173',
    env: { VITE_API_BASE_URL: 'https://api.test' },
    reuseExistingServer: false,
    timeout: 120_000,
  },
});
