import { test } from '@playwright/test'

// REVIEW_PATHS is a comma-separated list of app paths of the changed screens.
const paths = (process.env.REVIEW_PATHS ?? '/').split(',').map((p) => p.trim()).filter(Boolean)

for (const path of paths) {
  test(`screenshot ${path}`, async ({ page }, testInfo) => {
    await page.goto(path)
    await page.waitForLoadState('networkidle')
    const slug = path.replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '') || 'home'
    await page.screenshot({
      path: `review-screenshots/${testInfo.project.name}-${slug}.png`,
      fullPage: true,
    })
  })
}
