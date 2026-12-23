import { expect, test } from '@playwright/test'

test('shows the hello-world page', async ({ page }) => {
  await page.goto('/')
  expect(await page.evaluate(() => navigator.maxTouchPoints)).toBeGreaterThan(0)
  await expect(page.getByRole('heading', { name: 'Parauta' })).toBeVisible()
  await expect(page.getByText('A notebook for every GitHub issue.')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Get started' })).toBeVisible()
  await expect(page).toHaveScreenshot({ fullPage: true })
})

test('serves synthetic notebooks in demo mode', async ({ request }) => {
  const notebooks = await (await request.get('/api/notebooks')).json()
  expect(notebooks.map((notebook: { id: string }) => notebook.id)).toContain(
    'demo/garden-journal',
  )
})
