import { defineConfig, devices } from '@playwright/test'
import { BASE_URL, LOCAL, stateFile } from './tests/e2e/target.ts'

// Runs against a server that is already up: the local app, or a deployed one with BASE_URL=https://…
// The setup project signs in once and each browser project reuses that session in its own workspace.
export default defineConfig({
  testDir: 'tests/e2e',
  fullyParallel: true,
  // The local dev server sets the pace: past four browsers pages only load slower
  workers: LOCAL ? 4 : undefined,
  expect: { timeout: 15_000 },
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? 'github' : 'list',
  use: {
    baseURL: BASE_URL,
    trace: 'retain-on-failure',
  },
  projects: [
    { name: 'setup', testMatch: /auth\.setup\.ts/ },
    { name: 'desktop', use: { ...devices['Desktop Chrome'], viewport: { width: 1600, height: 1000 }, storageState: stateFile('desktop') }, dependencies: ['setup'] },
    { name: 'mobile', use: { ...devices['Pixel 7'], storageState: stateFile('mobile') }, dependencies: ['setup'] },
  ],
})
