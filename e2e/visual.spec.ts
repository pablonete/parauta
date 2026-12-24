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

test('page view', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Garden journal', exact: true }).click()
  await page.getByRole('button', { name: 'Plant the tomatoes' }).click()
  await expect(page.getByLabel('Issue')).toBeVisible()
  await expect(page.getByText('History (2 comments)')).toBeVisible()
  await expect(page).toHaveScreenshot('page-view.png', { fullPage: true })
})

test('drawing on a page', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Garden journal', exact: true }).click()
  await page.getByRole('button', { name: 'Plant the tomatoes' }).click()
  await page.getByRole('button', { name: 'Draw with pen' }).click()
  const layer = page.getByLabel('Drawing layer')
  await layer.evaluate((element) => {
    window.scrollTo(0, element.getBoundingClientRect().top + window.scrollY - 150)
  })
  const box = (await layer.boundingBox())!
  await page.mouse.move(box.x + 20, box.y + 20)
  await page.mouse.down()
  await page.mouse.move(box.x + 100, box.y + 60, { steps: 4 })
  await page.mouse.up()
  await expect(layer.locator('polyline')).toHaveCount(1)
  await page.getByRole('button', { name: 'Add numbered comment' }).click()
  const updatedBox = (await layer.boundingBox())!
  await page.mouse.click(updatedBox.x + updatedBox.width / 2, updatedBox.y + updatedBox.height * 0.1)
  await page.getByRole('textbox', { name: 'Comment 1' }).fill('Review this point.')
  await page.getByRole('button', { name: 'Add comment' }).click()
  await expect(page).toHaveScreenshot('drawing-page.png')
})

test('comments panel', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Garden journal', exact: true }).click()
  await page.getByRole('button', { name: 'Plant the tomatoes' }).click()
  await page.getByRole('button', { name: 'Comments (2)' }).click()
  await expect(page.getByRole('dialog', { name: 'Comments panel' })).toBeVisible()
  await expect(page).toHaveScreenshot('comments-panel.png')
})
