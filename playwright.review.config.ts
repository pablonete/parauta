import { defineConfig } from '@playwright/test'
import base from './playwright.config'

// Used by reviewers only: captures screenshots, asserts nothing. See `npm run review:screenshots`.
export default defineConfig({
  ...base,
  testDir: './review',
  globalSetup: './review/clean.ts',
  retries: 0,
  reporter: 'list',
  outputDir: 'review-screenshots/.results',
})
