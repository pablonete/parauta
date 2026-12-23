import { expect, test } from '@playwright/test'

// Baselines live in e2e/visual.spec.ts-snapshots. Update them only intentionally
// with `npm run test:visual:update` and explain why in the PR.
test('home screen', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('heading', { name: 'Garden journal' })).toBeVisible()
  await expect(page).toHaveScreenshot('home-screen.png', { fullPage: true })
})

test('notebook view', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Garden journal', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Plant the tomatoes' })).toBeVisible()
  await expect(page).toHaveScreenshot('notebook-view.png', { fullPage: true })
})
