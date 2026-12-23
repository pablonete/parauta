import { defineConfig, devices } from '@playwright/test'

export default defineConfig({
  testDir: './e2e',
  fullyParallel: true,
  retries: process.env.CI ? 2 : 0,
  reporter: [['list'], ['json', { outputFile: 'playwright-report/results.json' }]],
  expect: { toHaveScreenshot: { animations: 'disabled', caret: 'hide' } },
  use: {
    baseURL: 'http://127.0.0.1:4173',
    hasTouch: true,
    trace: 'retain-on-failure',
  },
  projects: [
    { name: 'phone-portrait', use: { ...devices['iPhone 13'], defaultBrowserType: 'chromium' } },
    { name: 'phone-landscape', use: { viewport: { width: 844, height: 390 } } },
    { name: 'tablet-portrait', use: { viewport: { width: 820, height: 1180 } } },
    { name: 'tablet-landscape', use: { viewport: { width: 1180, height: 820 } } },
  ],
  webServer: {
    command: 'npm run dev:server',
    env: { PARAUTA_DEMO: '1' },
    url: 'http://127.0.0.1:4173/api/health',
    reuseExistingServer: false,
  },
})
