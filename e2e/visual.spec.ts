import { expect, test } from '@playwright/test'

// Baselines live in e2e/visual.spec.ts-snapshots. Update them only intentionally
// with `npm run test:visual:update` and explain why in the PR.
test('notebook home screen', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('heading', { name: 'Parauta' })).toBeVisible()
  await expect(page).toHaveScreenshot('welcome-screen.png', { fullPage: true })
})
