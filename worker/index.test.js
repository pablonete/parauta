import { expect, test } from 'vitest'

import worker from './index.js'

const get = (path, init) => worker.fetch(new Request(`https://sample.example.com${path}`, init))

test('worker serves demo mode, health and synthetic notebooks', async () => {
  expect(await (await get('/api/mode')).json()).toEqual({ demo: true })
  expect(await (await get('/api/health')).json()).toEqual({ status: 'ok' })
  const notebooks = await (await get('/api/notebooks')).json()
  expect(notebooks.length).toBeGreaterThan(0)
  const issue = await (await get('/api/notebooks/demo/garden-journal/issues/1')).json()
  expect(issue.comments.length).toBeGreaterThan(0)
  const comments = await (
    await get('/api/notebooks/demo/garden-journal/issues/1/comments')
  ).json()
  expect(comments[0].author).toBe('demo-gardener')
  const recent = await (await get('/api/recent-issues')).json()
  expect(recent.length).toBeGreaterThan(0)
  expect(recent.length).toBeLessThanOrEqual(30)
  expect(recent[0]).toMatchObject({ notebookId: expect.any(String), title: expect.any(String) })
  expect((await get('/api/notebooks/demo/nope')).status).toBe(404)
  expect((await get('/api/notebooks', { method: 'POST' })).status).toBe(405)
  expect((await get('/api/repos/o/r/issues')).status).toBe(501)
})
