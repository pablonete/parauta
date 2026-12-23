import { expect, test } from '@playwright/test'

test('lists the notebooks on the home page', async ({ page }) => {
  await page.goto('/')
  expect(await page.evaluate(() => navigator.maxTouchPoints)).toBeGreaterThan(0)
  await expect(page.getByRole('heading', { name: 'Parauta' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Garden journal' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Trip planner' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Recently updated' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Fix the watering schedule' })).toHaveCount(0)
  await expect(page.getByRole('heading', { name: 'Sketch the coastal route' })).toBeVisible()
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth > window.innerWidth,
  )
  expect(overflow).toBe(false)
})

test('serves synthetic notebooks in demo mode', async ({ request }) => {
  const notebooks = await (await request.get('/api/notebooks')).json()
  expect(notebooks.map((notebook: { id: string }) => notebook.id)).toContain(
    'demo/garden-journal',
  )
})

test('long notebook names do not overflow the page', async ({ page }) => {
  const name = 'x'.repeat(100)
  await page.route('**/api/notebooks', (route) =>
    route.fulfill({
      json: [{ id: `demo/${name}`, name, description: name, issueCount: 1 }],
    }),
  )
  await page.route('**/api/recent-issues', (route) =>
    route.fulfill({
      json: [
        { notebookId: `demo/${name}`, notebookName: `demo/${name}`, number: 1, title: name, updatedAt: '2026-03-12T09:00:00Z' },
      ],
    }),
  )
  await page.goto('/')
  await expect(page.getByRole('heading', { name }).first()).toBeVisible()
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
  )
  expect(overflow).toBe(false)
})

test('hides a notebook and adds one by URL', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Hide Trip planner' }).click()
  await expect(page.getByRole('heading', { name: 'Trip planner' })).toBeHidden()
  await page.reload()
  await expect(page.getByRole('heading', { name: 'Trip planner' })).toBeHidden()

  await page.getByLabel('Add a notebook by URL').fill('https://github.com/demo/trip-planner')
  await page.getByRole('button', { name: 'Add' }).click()
  await expect(page.getByRole('heading', { name: 'Trip planner' })).toBeVisible()
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth > window.innerWidth,
  )
  expect(overflow).toBe(false)
})

test('opens a notebook and shows its pages', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Garden journal', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Order compost for the beds' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Plant the tomatoes' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Fix the watering schedule' })).toHaveCount(0)
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth > window.innerWidth,
  )
  expect(overflow).toBe(false)
})

test('opens a page and switches issue and repository from the header', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Garden journal', exact: true }).click()
  await page.getByRole('button', { name: 'Plant the tomatoes' }).click()
  await expect(page.getByRole('heading', { name: 'Plant the tomatoes' })).toBeVisible()
  await expect(page.getByText('Move the seedlings outside')).toBeVisible()
  await expect(page.getByText('History (2 comments)')).toBeVisible()
  await page.getByText('History (2 comments)').click()
  await page.getByRole('button', { name: /demo-neighbour/ }).click()
  await expect(page.getByText('I can lend you some bamboo stakes.')).toBeVisible()
  await page.getByRole('button', { name: 'Description' }).click()
  await expect(page.getByText('Move the seedlings outside')).toBeVisible()
  await expect(page.getByRole('button', { name: /demo-gardener/ })).toBeVisible()
  await page.getByLabel('Issue').selectOption('3')
  await expect(page.getByRole('heading', { name: 'Order compost for the beds' })).toBeVisible()
  await page.getByLabel('Repository').selectOption('demo/trip-planner')
  await expect(page.getByRole('heading', { name: 'Sketch the coastal route' })).toBeVisible()
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth > window.innerWidth,
  )
  expect(overflow).toBe(false)
})

test('long repository and issue names do not overflow the page view', async ({ page }) => {
  const name = 'x'.repeat(60)
  const id = `demo/${name}`
  await page.route('**/api/notebooks', (route) =>
    route.fulfill({ json: [{ id, name: id, description: null, issueCount: 1 }] }),
  )
  await page.route('**/api/recent-issues', (route) => route.fulfill({ json: [] }))
  await page.route(`**/api/notebooks/${id}/issues`, (route) =>
    route.fulfill({
      json: [
        { number: 1, title: name, state: 'open', body: name, labels: [{ name, color: null }], assignee: { login: name, avatarUrl: null }, updatedAt: '2026-03-12T09:00:00Z' },
      ],
    }),
  )
  await page.goto('/')
  await page.getByRole('button', { name: id, exact: true }).click()
  await page.getByRole('button', { name }).click()
  await expect(page.getByLabel('Issue')).toBeVisible()
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
  )
  expect(overflow).toBe(false)
})
