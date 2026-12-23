import { createHash } from 'node:crypto'
import { expect, test } from '@playwright/test'

// REVIEW_PATHS is a comma-separated list of app paths of the changed screens.
const paths = (process.env.REVIEW_PATHS ?? '/').split(',').map((p) => p.trim()).filter(Boolean)

for (const path of paths) {
  test(`screenshot ${path}`, async ({ page }, testInfo) => {
    const response = await page.goto(path)
    expect(response?.ok(), `${path} did not return an OK response`).toBe(true)
    await page.waitForLoadState('networkidle')
    const slug = path.replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '') || 'home'
    const hash = createHash('sha1').update(path).digest('hex').slice(0, 6)
    await page.screenshot({
      path: `review-screenshots/${testInfo.project.name}-${slug}-${hash}.png`,
      fullPage: true,
    })
  })
}
