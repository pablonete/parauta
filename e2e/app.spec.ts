import { readFileSync } from 'node:fs'
import { expect, test, type Page } from '@playwright/test'

// Selects like a user: a real mouse drag ending below the text on desktop-style
// viewports, and the browser's own selection (as touch handles do) on touch phones.
async function selectPageText(page: Page) {
  const box = (await page.locator('.page-body').boundingBox())!
  await page.mouse.move(box.x + 1, box.y + 4)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width - 1, box.y + box.height + 12, { steps: 8 })
  await page.mouse.up()
  if (await page.evaluate(() => window.getSelection()!.toString().trim())) return
  await page.locator('.page-body').evaluate((element) => {
    window.getSelection()!.selectAllChildren(element)
  })
}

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
  await expect(page.locator('.history-dropdown')).not.toHaveAttribute('open')
  await expect(page.getByText('Comment by demo-neighbour')).toBeVisible()
  await page.getByText('History (2 comments)').click()
  await page.getByRole('button', { name: 'Description' }).click()
  await expect(page.locator('.history-dropdown')).not.toHaveAttribute('open')
  await expect(page.getByText('Move the seedlings outside')).toBeVisible()
  await expect(page.getByText('Assigned to demo-gardener')).toBeVisible()
  await page.getByLabel('Issue').selectOption('3')
  await expect(page.getByRole('heading', { name: 'Order compost for the beds' })).toBeVisible()
  await page.getByLabel('Repository').selectOption('demo/trip-planner')
  await expect(page.getByRole('heading', { name: 'Sketch the coastal route' })).toBeVisible()
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth > window.innerWidth,
  )
  expect(overflow).toBe(false)
})

test('draws on the page and keeps finger gestures for scrolling in pen mode', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Garden journal', exact: true }).click()
  await page.getByRole('button', { name: 'Plant the tomatoes' }).click()
  await page.getByRole('button', { name: 'Draw with pen' }).click()
  const layer = page.getByLabel('Drawing layer')
  await layer.scrollIntoViewIfNeeded()
  const initialLayerTop = await layer.evaluate((element) => element.getBoundingClientRect().top + window.scrollY)
  await layer.evaluate((element) => {
    const rect = element.getBoundingClientRect()
    for (const [type, x, y] of [['pointerdown', 10, 10], ['pointermove', 60, 40], ['pointerup', 60, 40]] as const) {
      element.dispatchEvent(new PointerEvent(type, {
        bubbles: true, pointerId: 12, pointerType: 'pen', clientX: rect.left + x, clientY: rect.top + y,
      }))
    }
  })
  await expect(layer.locator('polyline')).toHaveCount(1)
  expect(await layer.evaluate((element) => element.getBoundingClientRect().top + window.scrollY)).toBe(initialLayerTop)
  await layer.evaluate((element) => {
    for (const [type, y] of [['pointerdown', 120], ['pointermove', 60], ['pointerup', 60]] as const) {
      element.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerId: 13, pointerType: 'touch', clientY: y }))
    }
  })
  await expect(layer.locator('polyline')).toHaveCount(1)
  await page.evaluate(() => { document.body.style.minHeight = '2500px' })
  await layer.scrollIntoViewIfNeeded()
  const touchBox = (await layer.boundingBox())!
  const touchX = touchBox.x + 30
  const touchY = Math.max(50, Math.min(touchBox.y + 80, page.viewportSize()!.height - 160))
  const beforeScroll = await page.evaluate(() => window.scrollY)
  const cdp = await page.context().newCDPSession(page)
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: touchX, y: touchY }] })
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: touchX, y: touchY - 50 }] })
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(beforeScroll)
  await expect(layer.locator('polyline')).toHaveCount(1)
  await cdp.detach()
  await page.getByRole('button', { name: 'Draw with finger' }).click()
  await layer.evaluate((element) => {
    const rect = element.getBoundingClientRect()
    for (const [type, x] of [['pointerdown', 10], ['pointermove', 60], ['pointerup', 60]] as const) {
      element.dispatchEvent(new PointerEvent(type, {
        bubbles: true, pointerId: 14, pointerType: 'touch', clientX: rect.left + x, clientY: rect.top + 10,
      }))
    }
  })
  await expect(layer.locator('polyline')).toHaveCount(2)
  await page.getByRole('button', { name: 'Undo stroke' }).click()
  await expect(layer.locator('polyline')).toHaveCount(1)
  await layer.scrollIntoViewIfNeeded()
  const box = (await layer.boundingBox())!
  await page.mouse.move(box.x + 20, box.y + 20)
  await page.mouse.down()
  await page.mouse.move(box.x + 80, box.y + 50, { steps: 4 })
  await page.mouse.up()
  await expect(layer.locator('polyline')).toHaveCount(2)
  await page.getByRole('button', { name: 'Read', exact: true }).click()
  await expect(layer).toHaveCSS('pointer-events', 'none')
})

test('comments on selected page text and adds the comment to the reply', async ({ page }) => {
  let postedBody: { body: string; attachments?: { contentType: string; data: string; alt: string }[] } | undefined
  await page.route('**/api/repos/demo/garden-journal/issues/*/comments/images', async (route) => {
    if (route.request().method() === 'POST') {
      postedBody = route.request().postDataJSON()
      await route.fulfill({ status: 201, json: { comment: { id: 8 } } })
      return
    }
    await route.continue()
  })
  await page.goto('/')
  await page.getByRole('button', { name: 'Garden journal', exact: true }).click()
  await page.getByRole('button', { name: 'Plant the tomatoes' }).click()

  await selectPageText(page)
  const selectedText = await page.evaluate(() => window.getSelection()!.toString().trim())
  expect(selectedText).toContain('Move the seedlings')
  const commentButton = page.getByRole('button', { name: 'Comment on selected text' })
  await expect(commentButton).toBeVisible()
  const buttonBox = await commentButton.boundingBox()
  expect(buttonBox!.height).toBeGreaterThanOrEqual(44)
  const viewport = page.viewportSize()!
  expect(buttonBox!.x).toBeGreaterThanOrEqual(0)
  expect(buttonBox!.x + buttonBox!.width).toBeLessThanOrEqual(viewport.width)
  await commentButton.click()

  const popup = page.getByRole('dialog', { name: 'Comment on selected text' })
  await expect(popup.getByText(selectedText)).toBeVisible()
  await popup.getByRole('textbox', { name: 'Comment' }).fill('Please clarify this.')
  await popup.getByRole('button', { name: 'Add comment' }).click()
  await expect(page.getByText('Feedback in this reply: 1 text comment')).toBeVisible()
  await page.getByRole('button', { name: 'Preview reply' }).click()
  const preview = page.getByRole('dialog', { name: 'Preview reply' })
  await expect(preview.getByRole('heading', { name: 'Text comment' })).toBeVisible()
  await expect(preview.locator('blockquote')).toContainText(selectedText.split('\n')[0])
  await expect(preview.getByAltText('Screenshot for in-place comment 1')).toBeVisible()
  await preview.getByRole('button', { name: 'Post reply' }).click()
  await expect.poll(() => postedBody?.body).toBe(
    `**Comment 1**\n\n${selectedText.split(/\r?\n/).map((line) => (line.trim() ? `> ${line}` : '>')).join('\n')}\n\nPlease clarify this.`,
  )
  expect(postedBody?.attachments).toHaveLength(1)
  expect(postedBody?.attachments?.[0]).toMatchObject({
    contentType: 'image/png',
    alt: 'Screenshot for in-place comment 1',
  })
  const screenshot = await page.evaluate(async (data) => {
    const image = new Image()
    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve()
      image.onerror = () => reject(new Error('Could not decode selected-text screenshot.'))
      image.src = `data:image/png;base64,${data}`
    })
    const canvas = document.createElement('canvas')
    canvas.width = image.naturalWidth
    canvas.height = image.naturalHeight
    const context = canvas.getContext('2d')!
    context.drawImage(image, 0, 0)
    const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data
    let highlight = 0
    let ink = 0
    for (let index = 0; index < pixels.length; index += 4) {
      const [r, g, b] = [pixels[index], pixels[index + 1], pixels[index + 2]]
      if (r > 240 && g > 200 && g < 245 && b < 200) highlight++
      else if (r < 100 && g < 100 && b < 100) ink++
    }
    return { width: image.naturalWidth, height: image.naturalHeight, highlight, ink }
  }, postedBody!.attachments![0].data)
  expect(screenshot.width).toBeGreaterThan(0)
  expect(screenshot.width).toBeLessThan(800)
  expect(screenshot.highlight).toBeGreaterThan(50)
  expect(screenshot.ink).toBeGreaterThan(20)
})

test('attaches the drawing to the reply as PNGs laid out at the size each stroke was drawn at', async ({ page }) => {
  let posted: { body: string; requestId: string; attachments: { contentType: string; data: string }[] } | undefined
  await page.route('**/api/repos/demo/garden-journal/issues/*/comments/images', async (route) => {
    posted = route.request().postDataJSON()
    await route.fulfill({ status: 201, json: { id: 8 } })
  })
  await page.goto('/')
  await page.getByRole('button', { name: 'Garden journal', exact: true }).click()
  await page.getByRole('button', { name: 'Plant the tomatoes' }).click()
  await page.getByRole('button', { name: 'Draw with finger' }).click()
  const layer = page.getByLabel('Drawing layer')
  const strokeAndMeasure = async (id: number) => {
    await layer.scrollIntoViewIfNeeded()
    return layer.evaluate((element, pointerId) => {
      const rect = element.getBoundingClientRect()
      for (const [type, x, y] of [['pointerdown', 10, 10], ['pointermove', 60, 40], ['pointerup', 60, 40]] as const) {
        element.dispatchEvent(new PointerEvent(type, {
          bubbles: true, pointerId, pointerType: 'touch', clientX: rect.left + x, clientY: rect.top + y,
        }))
      }
      return { width: Math.round(rect.width), height: Math.round(rect.height) }
    }, id)
  }
  const first = await strokeAndMeasure(21)
  const viewport = page.viewportSize()!
  await page.setViewportSize({ width: Math.max(320, Math.round(viewport.width * 0.7)), height: viewport.height })
  const second = await strokeAndMeasure(22)
  expect(second.width).not.toBe(first.width)
  await expect(page.getByText('Feedback in this reply: 1 drawing')).toBeVisible()
  await page.getByRole('button', { name: 'Preview reply' }).click()
  const preview = page.getByRole('dialog', { name: 'Preview reply' })
  await expect(preview.getByRole('heading', { name: 'Drawing' })).toBeVisible()
  await preview.getByRole('button', { name: 'Post reply' }).click()
  await expect.poll(() => posted?.attachments.length).toBe(2)
  const images = await page.evaluate(async (attachments) => Promise.all(attachments.map(async ({ data }) => {
    const image = new Image()
    await new Promise((resolve) => { image.onload = resolve; image.src = `data:image/png;base64,${data}` })
    const canvas = document.createElement('canvas')
    canvas.width = image.width
    canvas.height = image.height
    const context = canvas.getContext('2d')!
    context.drawImage(image, 0, 0)
    const { data: pixels } = context.getImageData(0, 0, canvas.width, canvas.height)
    let red = 0
    let dark = 0
    for (let index = 0; index < pixels.length; index += 4) {
      if (pixels[index] > 180 && pixels[index + 1] < 80 && pixels[index + 2] < 80) red++
      else if (pixels[index] < 100 && pixels[index + 1] < 100 && pixels[index + 2] < 100) dark++
    }
    return { width: image.width, height: image.height, red, dark }
  })), posted!.attachments)
  expect(posted!.attachments.every((attachment) => attachment.contentType === 'image/png')).toBe(true)
  const sizes = [first, second]
  images.forEach((image, index) => {
    // Each image keeps its layout's aspect ratio, with the text and one stroke in it
    expect(image.width / image.height).toBeCloseTo(sizes[index].width / sizes[index].height, 1)
    expect(image.red).toBeGreaterThan(0)
    expect(image.dark).toBeGreaterThan(0)
  })
  await expect(page.getByLabel('Drawing layer').locator('polyline')).toHaveCount(0)
})

test('pastes a screenshot, draws and pins a comment on it, then posts the annotated image', async ({ page }) => {
  let posted: { body: string; attachments: { contentType: string; data: string }[] } | undefined
  await page.route('**/api/repos/demo/garden-journal/issues/*/comments/images', async (route) => {
    posted = route.request().postDataJSON()
    await route.fulfill({ status: 201, json: { id: 8 } })
  })
  await page.goto('/')
  await page.getByRole('button', { name: 'Garden journal', exact: true }).click()
  await page.getByRole('button', { name: 'Plant the tomatoes' }).click()
  const pasteTarget = page.getByLabel('Paste a screenshot')
  await pasteTarget.evaluate(async (element) => {
    const canvas = document.createElement('canvas')
    canvas.width = 120
    canvas.height = 80
    const context = canvas.getContext('2d')!
    context.fillStyle = '#00aa22'
    context.fillRect(0, 0, canvas.width, canvas.height)
    const blob = await new Promise<Blob>((resolve) => canvas.toBlob((result) => resolve(result!)))
    const file = new File([blob], 'screenshot.png', { type: 'image/png' })
    const clipboard = new DataTransfer()
    clipboard.items.add(file)
    element.dispatchEvent(new ClipboardEvent('paste', { bubbles: true, clipboardData: clipboard }))
  })
  await expect(page.getByRole('img', { name: 'Pasted screenshot to annotate' })).toBeVisible()
  await page.getByRole('button', { name: 'Draw with finger' }).click()
  const layer = page.getByLabel('Drawing layer')
  await layer.scrollIntoViewIfNeeded()
  await layer.evaluate((element) => {
    const rect = element.getBoundingClientRect()
    for (const [type, x, y] of [['pointerdown', 10, 10], ['pointermove', 60, 40], ['pointerup', 60, 40]] as const) {
      element.dispatchEvent(new PointerEvent(type, {
        bubbles: true, pointerId: 31, pointerType: 'pen', clientX: rect.left + x, clientY: rect.top + y,
      }))
    }
  })
  await page.getByRole('button', { name: 'Add numbered comment' }).click()
  await layer.click({ position: { x: 90, y: 30 } })
  await page.getByLabel('Comment 1').fill('Review the highlighted area.')
  await page.getByRole('button', { name: 'Add comment' }).click()
  await page.getByRole('button', { name: 'Preview reply' }).click()
  const preview = page.getByRole('dialog', { name: 'Preview reply' })
  await expect(preview).toContainText('The pasted screenshot is attached')
  await expect(preview).toContainText('Review the highlighted area.')
  await preview.getByRole('button', { name: 'Post reply' }).click()
  await expect.poll(() => posted?.attachments.length).toBe(1)
  expect(posted?.body).toContain('Review the highlighted area.')
  expect(posted?.attachments[0].contentType).toBe('image/png')
  const colors = await page.evaluate(async (data) => {
    const image = new Image()
    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve()
      image.onerror = () => reject(new Error('Could not decode exported screenshot.'))
      image.src = `data:image/png;base64,${data}`
    })
    const canvas = document.createElement('canvas')
    canvas.width = image.width
    canvas.height = image.height
    const context = canvas.getContext('2d')!
    context.drawImage(image, 0, 0)
    const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data
    let green = 0
    let red = 0
    let blue = 0
    for (let index = 0; index < pixels.length; index += 4) {
      if (pixels[index + 1] > 120 && pixels[index] < 80) green++
      if (pixels[index] > 180 && pixels[index + 1] < 80) red++
      if (pixels[index + 2] > 160 && pixels[index] < 80) blue++
    }
    return { green, red, blue }
  }, posted!.attachments[0].data)
  expect(colors.green).toBeGreaterThan(0)
  expect(colors.red).toBeGreaterThan(0)
  expect(colors.blue).toBeGreaterThan(0)
})

test('posts numbered comments with their text and position and pins them on the image', async ({ page }) => {
  let posted: { body: string; attachments: { data: string }[] } | undefined
  await page.route('**/api/repos/demo/garden-journal/issues/*/comments/images', async (route) => {
    posted = route.request().postDataJSON()
    await route.fulfill({ status: 201, json: { id: 8 } })
  })
  await page.goto('/')
  await page.getByRole('button', { name: 'Garden journal', exact: true }).click()
  await page.getByRole('button', { name: 'Plant the tomatoes' }).click()
  await page.getByRole('button', { name: 'Add numbered comment' }).click()
  const layer = page.getByLabel('Drawing layer')
  await layer.scrollIntoViewIfNeeded()
  const box = (await layer.boundingBox())!
  await layer.click({ position: { x: box.width / 2, y: 20 } })
  await page.getByLabel('Comment 1').fill('Plant them here')
  await page.getByRole('button', { name: 'Add comment' }).click()
  await expect(page.getByTestId('drawing-pin')).toHaveText('1')
  await page.getByRole('button', { name: 'Preview reply' }).click()
  const preview = page.getByRole('dialog', { name: 'Preview reply' })
  await expect(preview).toContainText('1. Plant them here (50% from left')
  await preview.getByRole('button', { name: 'Post reply' }).click()
  await expect.poll(() => posted?.body).toMatch(/^Numbered comments on the drawing:\n\n1\. Plant them here \(50% from left, \d+% from top\)$/)
  expect(posted!.attachments).toHaveLength(1)
})

test('posts a typed comment that was not added yet, and keeps its text when the image is tapped again', async ({ page }) => {
  let posted: { body: string; attachments: { data: string }[] } | undefined
  await page.route('**/api/repos/demo/garden-journal/issues/*/comments/images', async (route) => {
    posted = route.request().postDataJSON()
    await route.fulfill({ status: 201, json: { id: 8 } })
  })
  await page.goto('/')
  await page.getByRole('button', { name: 'Garden journal', exact: true }).click()
  await page.getByRole('button', { name: 'Plant the tomatoes' }).click()
  await page.getByRole('button', { name: 'Add numbered comment' }).click()
  const layer = page.getByLabel('Drawing layer')
  await layer.scrollIntoViewIfNeeded()
  const box = (await layer.boundingBox())!
  await layer.click({ position: { x: box.width / 3, y: 20 } })
  await page.getByLabel('Comment 1').fill('Not added yet')
  await layer.scrollIntoViewIfNeeded()
  await layer.click({ position: { x: box.width / 2, y: 20 } })
  await expect(page.getByLabel('Comment 1')).toHaveValue('Not added yet')
  await expect(page.getByText('Feedback in this reply: 1 numbered comment')).toBeVisible()
  await page.getByRole('button', { name: 'Preview reply' }).click()
  await page.getByRole('dialog', { name: 'Preview reply' }).getByRole('button', { name: 'Post reply' }).click()
  await expect.poll(() => posted?.body).toMatch(/1\. Not added yet \(50% from left/)
})

test('keeps both the comment form and its pin on screen on a long page', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Garden journal', exact: true }).click()
  await page.getByRole('button', { name: 'Plant the tomatoes' }).click()
  await page.getByRole('button', { name: 'Add numbered comment' }).click()
  await page.locator('.drawing-page').evaluate((element) => { element.style.minHeight = '3000px' })
  const layer = page.getByLabel('Drawing layer')
  await layer.scrollIntoViewIfNeeded()
  await page.evaluate(() => window.scrollBy(0, 900))
  const viewport = page.viewportSize()!
  const dock = (await page.locator('.reply-dock').boundingBox())!
  // Tap low in the visible part of the page, where the form would cover it if it were not moved
  await page.mouse.click(viewport.width / 2, dock.y - 20)
  const form = page.getByRole('group', { name: 'New numbered comment' })
  await expect(form).toBeVisible()
  await page.getByLabel('Comment 1').pressSequentially('abc')
  const pinBox = (await page.getByTestId('drawing-pin').boundingBox())!
  const formBox = (await form.boundingBox())!
  expect(pinBox.y).toBeGreaterThanOrEqual(0)
  expect(pinBox.y + pinBox.height).toBeLessThanOrEqual(formBox.y)
  expect(formBox.y).toBeGreaterThanOrEqual(0)
  expect(formBox.y + formBox.height).toBeLessThanOrEqual(dock.y)
  await page.getByRole('button', { name: 'Add comment' }).click()
  const added = (await page.getByTestId('drawing-pin').boundingBox())!
  expect(added.y).toBeGreaterThanOrEqual(0)
  expect(added.y + added.height).toBeLessThanOrEqual(viewport.height)
})

test('keeps the pin of a comment that is still empty out of the exported page text', async ({ page }) => {
  const exportDark = async (withEmptyPin: boolean) => {
    let posted: { attachments: { data: string }[] } | undefined
    await page.route('**/api/repos/demo/garden-journal/issues/*/comments/images', async (route) => {
      posted = route.request().postDataJSON()
      await route.fulfill({ status: 201, json: { id: 8 } })
    })
    await page.goto('/')
    await page.getByRole('button', { name: 'Garden journal', exact: true }).click()
    await page.getByRole('button', { name: 'Plant the tomatoes' }).click()
    const layer = page.getByLabel('Drawing layer')
    await page.getByRole('button', { name: 'Draw with finger' }).click()
    await layer.scrollIntoViewIfNeeded()
    await layer.evaluate((element) => {
      const rect = element.getBoundingClientRect()
      for (const [type, x, y] of [['pointerdown', 5, 5], ['pointermove', 10, 8], ['pointerup', 10, 8]] as const) {
        element.dispatchEvent(new PointerEvent(type, {
          bubbles: true, pointerId: 31, pointerType: 'touch', clientX: rect.left + x, clientY: rect.top + y,
        }))
      }
    })
    if (withEmptyPin) {
      await page.getByRole('button', { name: 'Add numbered comment' }).click()
      // Over the first text, where a stray digit would damage it
      const spot = await layer.evaluate((element) => {
        const page = element.parentElement!
        const walker = document.createTreeWalker(page, NodeFilter.SHOW_TEXT)
        for (let node = walker.nextNode(); node; node = walker.nextNode()) {
          if (!node.textContent?.trim()) continue
          const range = document.createRange()
          range.selectNodeContents(node)
          const rect = range.getBoundingClientRect()
          const layerRect = element.getBoundingClientRect()
          return { x: rect.left + 8 - layerRect.left, y: rect.top + rect.height / 2 - layerRect.top }
        }
        return { x: 40, y: 20 }
      })
      await layer.click({ position: spot })
      await expect(page.getByTestId('drawing-pin')).toHaveText('1')
    }
    await page.getByRole('button', { name: 'Preview reply' }).click()
    await page.getByRole('dialog', { name: 'Preview reply' }).getByRole('button', { name: 'Post reply' }).click()
    await expect.poll(() => posted?.attachments.length).toBe(1)
    return page.evaluate(async (data) => {
      const image = new Image()
      await new Promise((resolve) => { image.onload = resolve; image.src = `data:image/png;base64,${data}` })
      const canvas = document.createElement('canvas')
      canvas.width = image.width
      canvas.height = image.height
      const context = canvas.getContext('2d')!
      context.drawImage(image, 0, 0)
      const { data: pixels } = context.getImageData(0, 0, canvas.width, canvas.height)
      let dark = 0
      for (let index = 0; index < pixels.length; index += 4) {
        if (pixels[index] < 100 && pixels[index + 1] < 100 && pixels[index + 2] < 100) dark++
      }
      return dark
    }, posted!.attachments[0].data)
  }
  const plain = await exportDark(false)
  await page.unroute('**/api/repos/demo/garden-journal/issues/*/comments/images')
  expect(await exportDark(true)).toBe(plain)
})

test('shows the comment button when a drag ends over the reply dock', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Garden journal', exact: true }).click()
  await page.getByRole('button', { name: 'Plant the tomatoes' }).click()
  const box = (await page.locator('.page-body').boundingBox())!
  const dock = (await page.locator('.reply-dock').boundingBox())!
  await page.mouse.move(box.x + 1, box.y + 4)
  await page.mouse.down()
  await page.mouse.move(dock.x + dock.width / 2, dock.y + 10, { steps: 8 })
  await page.mouse.up()
  const dragEndedInDock = await page.evaluate(() => {
    const selection = window.getSelection()!
    return (
      selection.toString().trim() !== '' &&
      !document.querySelector('.page-body')!.contains(selection.focusNode)
    )
  })
  if (!dragEndedInDock) {
    // Some browsers stop the drag at the text; force the end over the dock.
    await page.evaluate(() => {
      const body = document.querySelector('.page-body')!
      const dockNode = document.querySelector('.reply-dock')!
      window.getSelection()!.setBaseAndExtent(body, 0, dockNode, 0)
    })
  }
  await expect(page.getByRole('button', { name: 'Comment on selected text' })).toBeVisible()
  await page.getByRole('button', { name: 'Comment on selected text' }).click()
  await expect(
    page.getByRole('dialog', { name: 'Comment on selected text' }).getByText(/Move the seedlings/),
  ).toBeVisible()
})

test('shows the comment button after triple-clicking the last paragraph', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Garden journal', exact: true }).click()
  await page.getByRole('button', { name: 'Plant the tomatoes' }).click()
  const box = (await page.locator('.page-body').boundingBox())!
  await page.mouse.click(box.x + 8, box.y + 8, { clickCount: 3 })
  // A triple click on the last paragraph extends the selection to the next block, which can be outside the page text.
  await page.evaluate(() => {
    const body = document.querySelector('.page-body')!
    const dockNode = document.querySelector('.reply-dock')!
    window.getSelection()!.setBaseAndExtent(body.firstChild!, 0, dockNode, 0)
  })
  await expect(page.getByRole('button', { name: 'Comment on selected text' })).toBeVisible()
})

test('keeps Cancel and Post reachable when the reply has many long comments', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Garden journal', exact: true }).click()
  await page.getByRole('button', { name: 'Plant the tomatoes' }).click()
  for (let i = 0; i < 6; i++) {
    await selectPageText(page)
    await page.getByRole('button', { name: 'Comment on selected text' }).click()
    await page.getByRole('textbox', { name: 'Comment' }).fill(`Comment ${i + 1}: ${'long '.repeat(40)}`)
    await page.getByRole('button', { name: 'Add comment' }).click()
  }
  await page.getByRole('textbox', { name: 'Reply' }).fill('x'.repeat(1500))
  await page.getByRole('button', { name: 'Preview reply' }).click()
  const preview = page.getByRole('dialog', { name: 'Preview reply' })
  for (const name of ['Cancel', 'Post reply']) {
    const box = (await preview.getByRole('button', { name }).first().boundingBox())!
    const viewport = page.viewportSize()!
    expect(box.y).toBeGreaterThanOrEqual(0)
    expect(box.y + box.height).toBeLessThanOrEqual(viewport.height)
  }
  const dialogBox = (await preview.boundingBox())!
  expect(dialogBox.y + dialogBox.height).toBeLessThanOrEqual(page.viewportSize()!.height)
})

test('opens the comments panel and expands and collapses each comment', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Garden journal', exact: true }).click()
  await page.getByRole('button', { name: 'Plant the tomatoes' }).click()

  const trigger = page.getByRole('button', { name: 'Comments (2)' })
  await trigger.click()
  const panel = page.getByRole('dialog', { name: 'Comments panel' })
  await expect(panel).toBeVisible()
  const triggerHeight = await trigger.evaluate((element) => element.getBoundingClientRect().height)
  expect(triggerHeight).toBeGreaterThanOrEqual(44)
  const closeButton = page.getByRole('button', { name: 'Close comments', exact: true })
  const closeButtonHeight = await closeButton.evaluate(
    (element) => element.getBoundingClientRect().height,
  )
  expect(closeButtonHeight).toBeGreaterThanOrEqual(44)
  expect(await page.evaluate(() => getComputedStyle(document.body).overflow)).toBe('hidden')
  const lastCommentSummary = panel.locator('.comment-entry summary').last()
  await page.keyboard.press('Tab')
  await expect(closeButton).toBeFocused()
  await page.keyboard.press('Shift+Tab')
  await expect(lastCommentSummary).toBeFocused()
  await page.keyboard.press('Tab')
  await expect(closeButton).toBeFocused()

  const firstComment = panel.getByText('demo-neighbour')
  const secondComment = panel.getByText('demo-gardener')
  await firstComment.click()
  await expect(panel.getByText('I can lend you some bamboo stakes.')).toBeVisible()
  await expect(panel.getByText('Seedlings look strong this week.')).toBeHidden()
  await secondComment.click()
  await expect(panel.getByText('Seedlings look strong this week.')).toBeVisible()
  await firstComment.click()
  await expect(panel.getByText('I can lend you some bamboo stakes.')).toBeHidden()
  await page.keyboard.press('Escape')
  await expect(panel).toBeHidden()
  await expect(trigger).toBeFocused()
  expect(await page.evaluate(() => getComputedStyle(document.body).overflow)).not.toBe('hidden')

  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth > window.innerWidth,
  )
  expect(overflow).toBe(false)
})

test('long comment authors do not overflow the history dropdown', async ({ page }) => {
  const author = 'x'.repeat(60)
  await page.route('**/api/notebooks/demo/garden-journal/issues/1/comments', (route) =>
    route.fulfill({
      json: [{ id: 8, author, body: 'A note.', createdAt: '2026-05-04T11:30:00Z' }],
    }),
  )
  await page.goto('/')
  await page.getByRole('button', { name: 'Garden journal', exact: true }).click()
  await page.getByRole('button', { name: 'Plant the tomatoes' }).click()
  await page.getByText('History (1 comment)').click()
  await expect(page.getByRole('button', { name: new RegExp(author) })).toBeVisible()

  const overflow = await page.locator('.history-options').evaluate(
    (element) => element.scrollWidth > element.clientWidth,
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

test('the reply input stays on screen when the viewport shrinks', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Garden journal', exact: true }).click()
  await page.getByRole('button', { name: 'Plant the tomatoes' }).click()
  const handle = page.getByRole('separator', { name: 'Resize reply input' })
  await handle.focus()
  for (let i = 0; i < 40; i++) await page.keyboard.press('ArrowUp')
  const { width, height } = page.viewportSize()!
  await page.setViewportSize({ width: Math.min(width, height), height: Math.min(width, height) / 2 })
  const box = await handle.boundingBox()
  expect(box!.y).toBeGreaterThanOrEqual(0)
  const dock = await page.locator('.reply-dock').boundingBox()
  expect(dock!.height).toBeLessThanOrEqual(page.viewportSize()!.height / 2 + 1)
})

test('the reply input is fully visible at its minimum height', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Garden journal', exact: true }).click()
  await page.getByRole('button', { name: 'Plant the tomatoes' }).click()
  const handle = page.getByRole('separator', { name: 'Resize reply input' })
  await handle.focus()
  for (let i = 0; i < 40; i++) await page.keyboard.press('ArrowDown')
  const textarea = await page.locator('.reply-input').boundingBox()
  const button = await page.getByRole('button', { name: 'Preview reply' }).boundingBox()
  const handleBox = await handle.boundingBox()
  expect(textarea!.y + textarea!.height).toBeLessThanOrEqual(page.viewportSize()!.height)
  expect(button!.y).toBeGreaterThanOrEqual(handleBox!.y + handleBox!.height)
})

test('the feedback counter does not overlap the typed reply', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Garden journal', exact: true }).click()
  await page.getByRole('button', { name: 'Plant the tomatoes' }).click()
  await page.getByRole('textbox', { name: 'Reply' }).fill('A very long reply without breaks. '.repeat(30))
  const counter = await page.locator('.reply-counter').boundingBox()
  const button = await page.getByRole('button', { name: 'Preview reply' }).boundingBox()
  const textarea = page.locator('.reply-input')
  const box = (await textarea.boundingBox())!
  const padding = await textarea.evaluate((el) => parseFloat(getComputedStyle(el).paddingRight))
  const textRight = box.x + box.width - padding
  expect(counter!.x).toBeGreaterThanOrEqual(textRight)
  expect(counter!.x + counter!.width).toBeLessThanOrEqual(button!.x)
})

test('previews and posts a reply as a comment', async ({ page }) => {
  let postedBody: unknown
  await page.route('**/api/repos/demo/garden-journal/issues/*/comments', async (route) => {
    if (route.request().method() === 'POST') {
      postedBody = route.request().postDataJSON()
      await route.fulfill({ status: 201, json: { id: 8, body: 'Review from the notebook.' } })
      return
    }
    await route.continue()
  })
  await page.goto('/')
  await page.getByRole('button', { name: 'Garden journal', exact: true }).click()
  await page.getByRole('button', { name: 'Plant the tomatoes' }).click()

  await page.getByRole('textbox', { name: 'Reply' }).fill('Review from the notebook.')
  const previewButton = page.getByRole('button', { name: 'Preview reply' })
  expect(await previewButton.evaluate((element) => element.getBoundingClientRect().height)).toBeGreaterThanOrEqual(44)
  await previewButton.click()
  const preview = page.getByRole('dialog', { name: 'Preview reply' })
  await expect(preview.getByText('Review from the notebook.')).toBeVisible()
  await preview.getByRole('button', { name: 'Post reply' }).click()
  await expect(preview).toHaveCount(0)
  expect(postedBody).toEqual({ body: 'Review from the notebook.' })
})

test('replying back posts the comment and hands the issue back', async ({ page }) => {
  const calls: string[] = []
  await page.route('**/api/repos/demo/garden-journal/issues/*/reply-back', async (route) => {
    if (route.request().method() === 'POST') {
      calls.push('reply-back')
      await route.fulfill({ status: 201, json: { comment: { id: 8 }, assignee: 'alice', assigned: true } })
      return
    }
    await route.fulfill({ json: { assignee: 'alice' } })
  })
  await page.goto('/')
  await page.getByRole('button', { name: 'Garden journal', exact: true }).click()
  await page.getByRole('button', { name: 'Plant the tomatoes' }).click()
  await page.getByRole('textbox', { name: 'Reply' }).fill('Done.')
  await page.getByRole('button', { name: 'Preview reply' }).click()
  const preview = page.getByRole('dialog', { name: 'Preview reply' })
  await preview.getByRole('button', { name: 'Choose how to reply' }).click()
  const menu = preview.getByRole('menu', { name: 'Reply options' })
  await expect(menu.getByRole('menuitem', { name: 'Reply back to alice' })).toBeEnabled()
  const box = await menu.boundingBox()
  const viewport = page.viewportSize()!
  expect(box!.x).toBeGreaterThanOrEqual(0)
  expect(box!.y).toBeGreaterThanOrEqual(0)
  expect(box!.x + box!.width).toBeLessThanOrEqual(viewport.width)
  await menu.getByRole('menuitem', { name: 'Reply back to alice' }).click()
  await expect(preview).toHaveCount(0)
  expect(calls).toEqual(['reply-back'])
})

test('the preview actions and menu stay on screen with a long reply', async ({ page }) => {
  await page.route('**/api/repos/demo/garden-journal/issues/*/reply-back', (route) =>
    route.fulfill({ json: { assignee: 'alice' } }),
  )
  await page.goto('/')
  await page.getByRole('button', { name: 'Garden journal', exact: true }).click()
  await page.getByRole('button', { name: 'Plant the tomatoes' }).click()
  await page.getByRole('textbox', { name: 'Reply' }).fill(Array.from({ length: 60 }, (_, i) => `Line ${i}`).join('\n'))
  await page.getByRole('button', { name: 'Preview reply' }).click()
  const preview = page.getByRole('dialog', { name: 'Preview reply' })
  const viewport = page.viewportSize()!
  const within = async (locator: ReturnType<typeof preview.locator>) => {
    const box = (await locator.boundingBox())!
    expect(box.y).toBeGreaterThanOrEqual(0)
    expect(box.y + box.height).toBeLessThanOrEqual(viewport.height)
  }
  await within(preview.getByRole('button', { name: 'Cancel' }))
  await within(preview.getByRole('button', { name: 'Reply back' }))
  await preview.getByRole('button', { name: 'Choose how to reply' }).click()
  await within(preview.getByRole('menuitem', { name: 'Reply', exact: true }))
  await page.keyboard.press('Escape')
  await expect(preview.getByRole('menu')).toHaveCount(0)
  await expect(preview).toBeVisible()
})

test('hides the text comment button while drawing and restores it after changing history', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Garden journal', exact: true }).click()
  await page.getByRole('button', { name: 'Plant the tomatoes' }).click()
  const commentButton = page.getByRole('button', { name: 'Comment on selected text' })
  const selectBody = () =>
    page.locator('.page-body').evaluate((element) => window.getSelection()!.selectAllChildren(element))

  await page.getByRole('button', { name: 'Draw with pen' }).click()
  await selectBody()
  await expect(commentButton).toBeHidden()

  await page.getByText('History (2 comments)').click()
  await page.getByRole('button', { name: /demo-neighbour/ }).click()
  await page.getByText('History (2 comments)').click()
  await page.getByRole('button', { name: 'Description' }).click()
  await expect(page.getByRole('button', { name: 'Read' })).toHaveAttribute('aria-pressed', 'true')
  await selectBody()
  await expect(commentButton).toBeVisible()
})

async function pasteInto(page: import('@playwright/test').Page, label: string, valid = true) {
  await page.getByLabel(label, { exact: true }).evaluate(async (element, isValid) => {
    const canvas = document.createElement('canvas')
    canvas.width = 120
    canvas.height = 80
    canvas.getContext('2d')!.fillRect(0, 0, 120, 80)
    const blob = isValid
      ? await new Promise<Blob>((resolve) => canvas.toBlob((result) => resolve(result!)))
      : new Blob(['not an image'], { type: 'image/png' })
    const clipboard = new DataTransfer()
    clipboard.items.add(new File([blob], 'screenshot.png', { type: 'image/png' }))
    element.dispatchEvent(new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: clipboard }))
  }, valid)
}

test('a corrupt pasted image keeps the marks, and a pasted image can be pasted in the reply box and removed', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Garden journal', exact: true }).click()
  await page.getByRole('button', { name: 'Plant the tomatoes' }).click()
  await page.getByRole('button', { name: 'Add numbered comment' }).click()
  const layer = page.getByLabel('Drawing layer')
  await layer.scrollIntoViewIfNeeded()
  await layer.click({ position: { x: 40, y: 40 } })
  await page.getByLabel('Comment 1').fill('Keep me')
  await page.getByRole('button', { name: 'Add comment' }).click()
  await pasteInto(page, 'Paste a screenshot', false)
  await expect(page.getByRole('alert')).toContainText('could not be read')
  await expect(page.getByRole('img', { name: 'Pasted screenshot to annotate' })).toHaveCount(0)
  await expect(page.getByTestId('drawing-pin')).toHaveCount(1)

  page.once('dialog', (dialog) => dialog.accept())
  await pasteInto(page, 'Reply')
  await expect(page.getByRole('img', { name: 'Pasted screenshot to annotate' })).toBeVisible()
  await expect(page.getByTestId('drawing-pin')).toHaveCount(0)
  await page.getByRole('button', { name: 'Remove pasted image' }).click()
  await expect(page.getByRole('img', { name: 'Pasted screenshot to annotate' })).toHaveCount(0)
  await expect(page.getByLabel('Drawing layer')).toBeVisible()
})

test('retrying a failed post after rotating keeps the request id for a pasted image', async ({ page }) => {
  const ids: string[] = []
  await page.route('**/api/repos/demo/garden-journal/issues/*/comments/images', async (route) => {
    ids.push(route.request().postDataJSON().requestId)
    await route.fulfill(ids.length === 1 ? { status: 500, json: { error: 'boom' } } : { status: 201, json: { id: 8 } })
  })
  await page.goto('/')
  await page.getByRole('button', { name: 'Garden journal', exact: true }).click()
  await page.getByRole('button', { name: 'Plant the tomatoes' }).click()
  await pasteInto(page, 'Paste a screenshot')
  await expect(page.getByRole('img', { name: 'Pasted screenshot to annotate' })).toBeVisible()
  await page.getByRole('button', { name: 'Preview reply' }).click()
  const preview = page.getByRole('dialog', { name: 'Preview reply' })
  await preview.getByRole('button', { name: 'Post reply' }).click()
  await expect.poll(() => ids.length).toBe(1)
  const { width, height } = page.viewportSize()!
  await page.setViewportSize({ width: height, height: width })
  await preview.getByRole('button', { name: 'Post reply' }).click()
  await expect.poll(() => ids.length).toBe(2)
  expect(ids[1]).toBe(ids[0])
})

test('pasting text and an image together into the reply keeps the text and the page', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Garden journal', exact: true }).click()
  await page.getByRole('button', { name: 'Plant the tomatoes' }).click()
  const reply = page.getByLabel('Reply', { exact: true })
  await reply.evaluate((element) => {
    const clipboard = new DataTransfer()
    clipboard.setData('text/plain', 'cell one\tcell two')
    clipboard.items.add(new File(['x'], 'cells.png', { type: 'image/png' }))
    element.dispatchEvent(new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: clipboard }))
  })
  await expect(page.getByRole('img', { name: 'Pasted screenshot to annotate' })).toHaveCount(0)
  await expect(page.getByLabel('Drawing layer')).toBeVisible()
})

test('renders a diagram on a page of a diagram repository', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Trip planner', exact: true }).click()
  await page.getByRole('button', { name: 'Sketch the coastal route' }).click()
  const diagram = page.getByRole('img', { name: /^Diagram:/ })
  await expect(diagram).toBeVisible()
  await expect(page.locator('.page-body')).toContainText('Draw the route and mark viewpoints')
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)
  expect(overflow).toBe(false)

  await page.getByRole('button', { name: 'Add numbered comment' }).click()
  const layer = page.getByLabel('Drawing layer')
  const box = (await diagram.boundingBox())!
  const layerBox = (await layer.boundingBox())!
  await layer.click({ position: { x: box.x - layerBox.x + box.width / 2, y: box.y - layerBox.y + box.height / 2 } })
  await page.getByLabel('Comment 1').fill('Add a ferry here')
  await page.getByRole('button', { name: 'Add comment' }).click()
  await expect(page.getByTestId('drawing-pin')).toHaveText('1')
})

test('does not paint the collapsed diagram source into the exported page text', async ({ page }) => {
  await page.addInitScript(() => {
    const painted: string[] = []
    ;(window as unknown as { painted: string[] }).painted = painted
    const original = CanvasRenderingContext2D.prototype.fillText
    CanvasRenderingContext2D.prototype.fillText = function (text: string, ...rest: [number, number]) {
      painted.push(text)
      return original.call(this, text, ...rest)
    }
  })
  await page.route('**/api/notebooks/demo/trip-planner/issues', async (route) => {
    const response = await route.fetch()
    const issues = await response.json()
    issues[0].body += '\n\nText after the diagram.'
    await route.fulfill({ response, json: issues })
  })
  await page.route('**/api/repos/demo/trip-planner/issues/*/comments/images', (route) =>
    route.fulfill({ status: 201, json: { id: 8 } }),
  )
  await page.goto('/')
  await page.getByRole('button', { name: 'Trip planner', exact: true }).click()
  await page.getByRole('button', { name: 'Sketch the coastal route' }).click()
  await expect(page.getByText('Text after the diagram.')).toBeVisible()
  await page.getByRole('button', { name: 'Add numbered comment' }).click()
  const layer = page.getByLabel('Drawing layer')
  await layer.click({ position: { x: 20, y: 20 } })
  await page.getByLabel('Comment 1').fill('Check the route')
  await page.getByRole('button', { name: 'Add comment' }).click()
  await page.getByRole('button', { name: 'Preview reply' }).click()
  await page.getByRole('dialog', { name: 'Preview reply' }).getByRole('button', { name: 'Post reply' }).click()
  await expect.poll(() => page.evaluate(() => (window as unknown as { painted: string[] }).painted.join(' '))).toContain('after')
  const painted = await page.evaluate(() => (window as unknown as { painted: string[] }).painted.join(' '))
  expect(painted).not.toContain('flowchart')
  expect(painted).not.toContain('Cliff')
})

test('searches Wikimedia Commons for videos and comments at the current time', async ({ page }) => {
  await page.route('**/api/notebooks', (route) =>
    route.fulfill({ json: [{ id: 'demo/commons', name: 'Commons', description: 'Media research.', topics: ['parauta-plugin-commons'], issueCount: 1 }] }),
  )
  await page.route('**/api/recent-issues', (route) => route.fulfill({ json: [] }))
  await page.route('**/api/notebooks/demo/commons/issues', (route) =>
    route.fulfill({
      json: [{ number: 1, title: 'Review ocean rescue', state: 'open', labels: [], assignee: null, updatedAt: '2026-05-01T09:00:00Z', body: 'Review this clip.\ncommons: ocean rescue' }],
    }),
  )
  await page.route('**/api/notebooks/demo/commons/issues/1/comments', (route) => route.fulfill({ json: [] }))
  await page.route('https://commons.wikimedia.org/**', (route) =>
    route.fulfill({
      json: {
        query: {
          pages: {
            1: {
              title: 'File:Ocean.webm',
              imageinfo: [{
                url: 'https://upload.wikimedia.org/wikipedia/commons/a/a0/Ocean.webm',
                descriptionurl: 'https://commons.wikimedia.org/wiki/File:Ocean.webm',
                extmetadata: { LicenseShortName: { value: 'CC BY-SA 4.0' } },
              }],
            },
          },
        },
      },
    }),
  )
  await page.route('https://upload.wikimedia.org/**', (route) =>
    route.fulfill({ path: 'e2e/fixtures/clip.webm', contentType: 'video/webm' }),
  )
  await page.goto('/')
  await page.getByRole('button', { name: 'Commons', exact: true }).click()
  await page.getByRole('button', { name: 'Review ocean rescue' }).click()
  await expect(page.getByRole('heading', { name: 'Wikimedia Commons videos' })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Ocean.webm' })).toHaveAttribute(
    'href',
    'https://commons.wikimedia.org/wiki/File:Ocean.webm',
  )
  await expect(page.getByText('License: CC BY-SA 4.0')).toBeVisible()
  const video = page.locator('video')
  await expect(video).toHaveAttribute('src', 'https://upload.wikimedia.org/wikipedia/commons/a/a0/Ocean.webm')
  await expect.poll(() => video.evaluate((element: HTMLVideoElement) => element.readyState)).toBeGreaterThanOrEqual(1)
  await expect(page.locator('.page-body')).toContainText('Review this clip.')
  expect((await page.getByRole('button', { name: 'Comment at current time' }).boundingBox())!.height).toBeGreaterThanOrEqual(44)
  await page.getByRole('button', { name: 'Comment at current time' }).click()
  await expect(page.getByRole('textbox', { name: 'Reply' })).toHaveValue('0:00 ')
  expect(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)).toBe(false)
})

test('keeps marking disabled until the Commons search has loaded', async ({ page }) => {
  await page.route('**/api/notebooks', (route) =>
    route.fulfill({ json: [{ id: 'demo/commons', name: 'Commons', description: 'Media research.', topics: ['parauta-plugin-commons'], issueCount: 1 }] }),
  )
  await page.route('**/api/recent-issues', (route) => route.fulfill({ json: [] }))
  await page.route('**/api/notebooks/demo/commons/issues', (route) =>
    route.fulfill({
      json: [{ number: 1, title: 'Review waves', state: 'open', labels: [], assignee: null, updatedAt: '2026-05-01T09:00:00Z', body: 'Review this clip.\ncommons: slow waves' }],
    }),
  )
  await page.route('**/api/notebooks/demo/commons/issues/1/comments', (route) => route.fulfill({ json: [] }))
  let release!: () => void
  const gate = new Promise<void>((resolve) => { release = resolve })
  await page.route('https://commons.wikimedia.org/**', async (route) => {
    await gate
    await route.fulfill({
      json: { query: { pages: { 1: { title: 'File:Waves.webm', index: 1, imageinfo: [{ url: 'https://upload.wikimedia.org/wikipedia/commons/a/a0/Waves.webm' }] } } } },
    })
  })
  await page.route('https://upload.wikimedia.org/**', (route) =>
    route.fulfill({ path: 'e2e/fixtures/clip.webm', contentType: 'video/webm' }),
  )
  await page.goto('/')
  await page.getByRole('button', { name: 'Commons', exact: true }).click()
  await page.getByRole('button', { name: 'Review waves' }).click()
  await expect(page.getByText('Searching Wikimedia Commons')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Add numbered comment' })).toBeDisabled()
  await expect(page.getByRole('button', { name: 'Draw with pen' })).toBeDisabled()
  release()
  await expect(page.locator('video')).toHaveCount(1)
  await expect(page.getByRole('button', { name: 'Add numbered comment' })).toBeEnabled()
})

test('comments at a time position of a linked video and exports text where it is shown', async ({ page }) => {
  await page.addInitScript(() => {
    const painted: { text: string; y: number }[] = []
    ;(window as unknown as { painted: typeof painted }).painted = painted
    const original = CanvasRenderingContext2D.prototype.fillText
    CanvasRenderingContext2D.prototype.fillText = function (text: string, x: number, y: number) {
      painted.push({ text, y })
      return original.call(this, text, x, y)
    }
  })
  await page.route('**/api/notebooks', (route) =>
    route.fulfill({ json: [{ id: 'demo/clips', name: 'Clips', description: 'Video notes.', topics: ['parauta-plugin-video'], issueCount: 1 }] }),
  )
  await page.route('**/api/recent-issues', (route) => route.fulfill({ json: [] }))
  await page.route('**/api/notebooks/demo/clips/issues', (route) =>
    route.fulfill({
      json: [{ number: 1, title: 'Review the cut', state: 'open', labels: [], assignee: null, updatedAt: '2026-05-01T09:00:00Z', body: 'Please review.\n\nhttps://example.com/clip.webm\n\nThanks.' }],
    }),
  )
  await page.route('**/api/notebooks/demo/clips/issues/1/comments', (route) => route.fulfill({ json: [] }))
  await page.route('**/api/repos/demo/clips/issues/*/comments/images', (route) => route.fulfill({ status: 201, json: { id: 8 } }))
  await page.route('https://example.com/clip.webm', (route) =>
    route.fulfill({ path: 'e2e/fixtures/clip.webm', contentType: 'video/webm' }),
  )
  await page.goto('/')
  await page.getByRole('button', { name: 'Clips', exact: true }).click()
  await page.getByRole('button', { name: 'Review the cut' }).click()
  const video = page.locator('video')
  await expect(video).toHaveAttribute('src', 'https://example.com/clip.webm')
  await expect.poll(() => video.evaluate((element: HTMLVideoElement) => element.readyState)).toBeGreaterThanOrEqual(1)
  await expect(page.locator('.page-body')).toContainText('Please review.')
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)
  expect(overflow).toBe(false)
  const button = page.getByRole('button', { name: 'Comment at current time' })
  expect((await button.boundingBox())!.height).toBeGreaterThanOrEqual(44)
  await button.click()
  await expect(page.getByRole('textbox', { name: 'Reply' })).toHaveValue('0:00 ')

  await page.getByRole('button', { name: 'Add numbered comment' }).click()
  await page.getByLabel('Drawing layer').click({ position: { x: 20, y: 20 } })
  await page.getByLabel('Comment 1').fill('Check the cut')
  await page.getByRole('button', { name: 'Add comment' }).click()
  const offset = await page.evaluate(() => {
    const top = (text: string) => {
      const walker = document.createTreeWalker(document.querySelector('.page-body')!, NodeFilter.SHOW_TEXT)
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        const index = node.textContent!.indexOf(text)
        if (index < 0) continue
        const range = document.createRange()
        range.setStart(node, index)
        range.setEnd(node, index + text.length)
        return range.getBoundingClientRect().top
      }
      throw new Error(`No text ${text}`)
    }
    return top('Thanks.') - top('Please review.')
  })
  await page.getByRole('button', { name: 'Preview reply' }).click()
  await page.getByRole('dialog', { name: 'Preview reply' }).getByRole('button', { name: 'Post reply' }).click()
  await expect
    .poll(() => page.evaluate(() => (window as unknown as { painted: { text: string }[] }).painted.some((run) => run.text.includes('Thanks.'))))
    .toBe(true)
  const exported = await page.evaluate(() => {
    const painted = (window as unknown as { painted: { text: string; y: number }[] }).painted
    const y = (text: string) => painted.find((run) => run.text.includes(text))!.y
    return y('Thanks.') - y('Please review.')
  })
  expect(Math.abs(exported - offset)).toBeLessThan(2)
})

test('embeds a linked app in a sandboxed frame and comments on it', async ({ page }) => {
  await page.route('**/api/notebooks', (route) =>
    route.fulfill({ json: [{ id: 'demo/apps', name: 'Apps', description: 'App notes.', topics: ['parauta-plugin-app'], issueCount: 1 }] }),
  )
  await page.route('**/api/recent-issues', (route) => route.fulfill({ json: [] }))
  await page.route('**/api/notebooks/demo/apps/issues', (route) =>
    route.fulfill({
      json: [{ number: 1, title: 'Check the app', state: 'open', labels: [], assignee: null, updatedAt: '2026-05-01T09:00:00Z', body: 'Please try it.\n\nhttps://example.com/app\n\nThanks.' }],
    }),
  )
  await page.route('**/api/notebooks/demo/apps/issues/1/comments', (route) => route.fulfill({ json: [] }))
  await page.route('https://example.com/app', (route) =>
    route.fulfill({ contentType: 'text/html', body: '<h1 id="hello">Hello app</h1>' }),
  )
  await page.goto('/')
  await page.getByRole('button', { name: 'Apps', exact: true }).click()
  await page.getByRole('button', { name: 'Check the app' }).click()
  const frame = page.locator('iframe.app-frame')
  await expect(frame).toHaveAttribute('sandbox', 'allow-scripts allow-forms allow-popups')
  await expect(page.frameLocator('iframe.app-frame').locator('#hello')).toHaveText('Hello app')
  await expect(page.locator('.page-body')).toContainText('Please try it.')
  const box = (await frame.boundingBox())!
  expect(box.width).toBeLessThanOrEqual(page.viewportSize()!.width)
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)
  expect(overflow).toBe(false)
  const button = page.getByRole('button', { name: 'Comment on this app' })
  expect((await button.boundingBox())!.height).toBeGreaterThanOrEqual(44)
  await button.click()
  await expect(page.getByRole('textbox', { name: 'Reply' })).toHaveValue('Re https://example.com/app: ')
})

test('the app frame height does not depend on the viewport height', async ({ page }) => {
  await page.route('**/api/notebooks', (route) =>
    route.fulfill({ json: [{ id: 'demo/apps', name: 'Apps', description: 'App notes.', topics: ['parauta-plugin-app'], issueCount: 1 }] }),
  )
  await page.route('**/api/recent-issues', (route) => route.fulfill({ json: [] }))
  await page.route('**/api/notebooks/demo/apps/issues', (route) =>
    route.fulfill({
      json: [{ number: 1, title: 'Check the app', state: 'open', labels: [], assignee: null, updatedAt: '2026-05-01T09:00:00Z', body: 'Intro.\n\nhttps://example.com/app\n\nThanks.' }],
    }),
  )
  await page.route('**/api/notebooks/demo/apps/issues/1/comments', (route) => route.fulfill({ json: [] }))
  await page.route('https://example.com/app', (route) => route.fulfill({ contentType: 'text/html', body: '<p>app</p>' }))
  await page.goto('/')
  await page.getByRole('button', { name: 'Apps', exact: true }).click()
  await page.getByRole('button', { name: 'Check the app' }).click()
  const frame = page.locator('iframe.app-frame')
  await expect(frame).toBeVisible()
  const { width, height } = page.viewportSize()!
  const before = (await frame.boundingBox())!.height
  await page.setViewportSize({ width, height: Math.round(height * 0.6) })
  expect((await frame.boundingBox())!.height).toBe(before)
  await page.setViewportSize({ width, height: Math.round(height * 1.4) })
  expect((await frame.boundingBox())!.height).toBe(before)
})

test('exports the video frame that was marked, not the one showing when the reply is posted', async ({ page }) => {
  await page.route('**/api/notebooks', (route) =>
    route.fulfill({ json: [{ id: 'demo/clips', name: 'Clips', description: 'Video notes.', topics: ['parauta-plugin-video'], issueCount: 1 }] }),
  )
  await page.route('**/api/recent-issues', (route) => route.fulfill({ json: [] }))
  await page.route('**/api/notebooks/demo/clips/issues', (route) =>
    route.fulfill({
      json: [{ number: 1, title: 'Review the cut', state: 'open', labels: [], assignee: null, updatedAt: '2026-05-01T09:00:00Z', body: 'Please review.\n\nhttps://example.com/clip.webm\n\nThanks.' }],
    }),
  )
  await page.route('**/api/notebooks/demo/clips/issues/1/comments', (route) => route.fulfill({ json: [] }))
  const uploads: { body: string; attachments: { data: string }[] }[] = []
  await page.route('**/api/repos/demo/clips/issues/*/comments/images', (route) => {
    uploads.push(route.request().postDataJSON())
    return route.fulfill({ status: 201, json: { id: 8 } })
  })
  // Red for the first two seconds, then blue
  // Seeking needs byte ranges
  const clip = readFileSync('e2e/fixtures/two-color.webm')
  await page.route('https://example.com/clip.webm', (route) => {
    const range = /bytes=(\d+)-(\d*)/.exec(route.request().headers().range ?? '')
    const start = range ? Number(range[1]) : 0
    const end = range && range[2] ? Number(range[2]) : clip.length - 1
    return route.fulfill({
      status: range ? 206 : 200,
      body: clip.subarray(start, end + 1),
      headers: {
        'content-type': 'video/webm',
        'access-control-allow-origin': '*',
        'accept-ranges': 'bytes',
        'content-range': `bytes ${start}-${end}/${clip.length}`,
      },
    })
  })
  await page.goto('/')
  await page.getByRole('button', { name: 'Clips', exact: true }).click()
  await page.getByRole('button', { name: 'Review the cut' }).click()
  const video = page.locator('video')
  const seek = (seconds: number) =>
    video.evaluate(
      (element: HTMLVideoElement, time) =>
        new Promise<void>((resolve) => {
          element.addEventListener('seeked', () => requestAnimationFrame(() => resolve()), { once: true })
          element.currentTime = time
        }),
      seconds,
    )
  await expect.poll(() => video.evaluate((element: HTMLVideoElement) => element.readyState)).toBeGreaterThanOrEqual(2)
  await seek(1)
  await page.getByRole('button', { name: 'Comment at current time' }).click()
  await expect(page.getByRole('textbox', { name: 'Reply' })).toHaveValue('0:01 ')
  await page.getByRole('button', { name: 'Draw with finger' }).click()
  expect(await video.evaluate((element: HTMLVideoElement) => element.paused)).toBe(true)
  const layer = page.getByLabel('Drawing layer')
  await layer.dragTo(layer, { sourcePosition: { x: 20, y: 20 }, targetPosition: { x: 60, y: 40 } })
  await page.getByRole('button', { name: 'Read' }).click()
  await seek(3)
  // Marking a different frame asks first; declining keeps the marked one
  page.once('dialog', (dialog) => dialog.dismiss())
  await page.getByRole('button', { name: 'Draw with finger' }).click()
  await layer.dragTo(layer, { sourcePosition: { x: 30, y: 30 }, targetPosition: { x: 70, y: 50 } })
  await expect(layer.locator('polyline')).toHaveCount(1)
  await page.getByRole('button', { name: 'Read' }).click()
  const spot = await page.evaluate(() => {
    const area = document.querySelector('.drawing-page')!.getBoundingClientRect()
    const rect = document.querySelector('video')!.getBoundingClientRect()
    return { width: area.width, x: rect.left - area.left + rect.width / 2, y: rect.top - area.top + rect.height / 2 }
  })
  await page.getByRole('button', { name: 'Preview reply' }).click()
  await page.getByRole('dialog', { name: 'Preview reply' }).getByRole('button', { name: 'Post reply' }).click()
  await expect.poll(() => uploads.length).toBe(1)
  const pixel = await page.evaluate(async ({ data, spot }) => {
    const image = new Image()
    image.src = `data:image/png;base64,${data}`
    await image.decode()
    const canvas = document.createElement('canvas')
    canvas.width = image.width
    canvas.height = image.height
    const context = canvas.getContext('2d')!
    context.drawImage(image, 0, 0)
    const scale = image.width / spot.width
    return Array.from(context.getImageData(Math.round(spot.x * scale), Math.round(spot.y * scale), 1, 1).data)
  }, { data: uploads[0].attachments[0].data, spot })
  expect(pixel[0]).toBeGreaterThan(180)
  expect(pixel[2]).toBeLessThan(90)
})
