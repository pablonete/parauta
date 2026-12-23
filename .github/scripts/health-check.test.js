// @vitest-environment node

import assert from 'node:assert/strict'
import { test } from 'vitest'
import { checkHealth } from './health-check.js'

const ok = () => Response.json({ status: 'ok' })
const options = { attempts: 3, sleep: async () => {} }

test('passes on a healthy response and requests /api/health', async () => {
  const urls = []
  const fetchFn = async (url) => (urls.push(url), ok())
  assert.equal(await checkHealth('https://example.com/', { ...options, fetchFn }), true)
  assert.deepEqual(urls, ['https://example.com/api/health'])
})

test('retries after failures and succeeds', async () => {
  const responses = [new Response('down', { status: 503 }), Response.json({ status: 'error' }), ok()]
  const fetchFn = async () => responses.shift()
  assert.equal(await checkHealth('https://example.com', { ...options, fetchFn }), true)
})

test('fails after all attempts, including network errors and non-JSON bodies', async () => {
  let calls = 0
  const fetchFn = async () => {
    calls++
    if (calls === 1) throw new Error('connection refused')
    return new Response('<html>', { status: 200 })
  }
  assert.equal(await checkHealth('https://example.com', { ...options, fetchFn }), false)
  assert.equal(calls, 3)
})
