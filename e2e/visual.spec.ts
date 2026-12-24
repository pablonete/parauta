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
  await expect(page).toHaveScreenshot('drawing-page.png')
})

test('pasted image on a page', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Garden journal', exact: true }).click()
  await page.getByRole('button', { name: 'Plant the tomatoes' }).click()
  await page.getByLabel('Paste a screenshot').evaluate(async (element) => {
    const canvas = document.createElement('canvas')
    canvas.width = 240
    canvas.height = 160
    const context = canvas.getContext('2d')!
    context.fillStyle = '#ddf4ff'
    context.fillRect(0, 0, 240, 160)
    context.fillStyle = '#0969da'
    context.fillRect(20, 20, 120, 60)
    const blob = await new Promise<Blob>((resolve) => canvas.toBlob((result) => resolve(result!)))
    const clipboard = new DataTransfer()
    clipboard.items.add(new File([blob], 'screenshot.png', { type: 'image/png' }))
    element.dispatchEvent(new ClipboardEvent('paste', { bubbles: true, clipboardData: clipboard }))
  })
  const image = page.getByRole('img', { name: 'Pasted screenshot to annotate' })
  await expect(image).toBeVisible()
  await image.evaluate((element) => window.scrollTo(0, element.getBoundingClientRect().top + window.scrollY - 150))
  await expect(page).toHaveScreenshot('pasted-image.png')
})

test('comments panel', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Garden journal', exact: true }).click()
  await page.getByRole('button', { name: 'Plant the tomatoes' }).click()
  await page.getByRole('button', { name: 'Comments (2)' }).click()
  await expect(page.getByRole('dialog', { name: 'Comments panel' })).toBeVisible()
  await expect(page).toHaveScreenshot('comments-panel.png')
})

test('diagram page', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Trip planner', exact: true }).click()
  await page.getByRole('button', { name: 'Sketch the coastal route' }).click()
  await expect(page.getByRole('img', { name: /^Diagram:/ })).toBeVisible()
  await expect(page).toHaveScreenshot('diagram-page.png', { fullPage: true })
})
