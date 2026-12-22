import { expect, test } from '@playwright/test'

test('shows the hello-world page', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('heading', { name: 'Parauta' })).toBeVisible()
  await expect(page.getByText('A notebook for every GitHub issue.')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Get started' })).toBeVisible()
  await expect(page).toHaveScreenshot({ fullPage: true })
})
