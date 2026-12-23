// @vitest-environment node

import assert from 'node:assert/strict'

import { test } from 'vitest'

import { AiProviderError, createAiProvider } from './ai-provider.js'

test('is disabled unless key and model are configured', () => {
  assert.equal(createAiProvider({}), null)
  assert.equal(createAiProvider({ PARAUTA_AI_API_KEY: 'k' }), null)
  assert.equal(createAiProvider({ PARAUTA_AI_MODEL: 'm' }), null)
  assert.equal(createAiProvider({ PARAUTA_AI_API_KEY: ' ', PARAUTA_AI_MODEL: 'm' }), null)
})

test('sends a chat completion request and returns the text', async () => {
  const calls = []
  const fetchImpl = async (url, init) => {
    calls.push({ url, init })
    return Response.json({ choices: [{ message: { content: 'summary' } }] })
  }
  const provider = createAiProvider(
    { PARAUTA_AI_API_KEY: 'test-key', PARAUTA_AI_MODEL: 'm', PARAUTA_AI_BASE_URL: 'https://ai.example.com/v1/' },
    fetchImpl,
  )
  assert.equal(await provider.complete({ system: 'be brief', prompt: 'hi' }), 'summary')
  assert.equal(calls[0].url, 'https://ai.example.com/v1/chat/completions')
  assert.equal(calls[0].init.headers.authorization, 'Bearer test-key')
  assert.deepEqual(JSON.parse(calls[0].init.body), {
    model: 'm',
    messages: [
      { role: 'system', content: 'be brief' },
      { role: 'user', content: 'hi' },
    ],
  })
})

test('throws AiProviderError without leaking the response body', async () => {
  const provider = createAiProvider(
    { PARAUTA_AI_API_KEY: 'k', PARAUTA_AI_MODEL: 'm' },
    async () => new Response('secret detail', { status: 429 }),
  )
  await assert.rejects(provider.complete({ prompt: 'hi' }), (error) => {
    assert.ok(error instanceof AiProviderError)
    assert.equal(error.status, 429)
    assert.ok(!error.message.includes('secret detail'))
    return true
  })
})

const configured = { PARAUTA_AI_API_KEY: 'k', PARAUTA_AI_MODEL: 'm' }

test('aborts a stalled request with a 504 error', async () => {
  const fetchImpl = (_url, init) =>
    new Promise((_resolve, reject) => {
      init.signal.addEventListener('abort', () => reject(init.signal.reason))
    })
  const provider = createAiProvider(configured, fetchImpl, 20)
  await assert.rejects(provider.complete({ prompt: 'hi' }), (error) => {
    assert.ok(error instanceof AiProviderError)
    assert.equal(error.status, 504)
    return true
  })
})

test('aborts a stalled response body with a 504 error', async () => {
  const fetchImpl = async (_url, init) => {
    const stream = new ReadableStream({
      start(controller) {
        init.signal.addEventListener('abort', () => controller.error(init.signal.reason))
      },
    })
    return new Response(stream)
  }
  const provider = createAiProvider(configured, fetchImpl, 20)
  await assert.rejects(provider.complete({ prompt: 'hi' }), (error) => error.status === 504)
})

test('maps network failures and malformed responses to 502', async () => {
  const failing = createAiProvider(configured, async () => {
    throw new TypeError('fetch failed')
  })
  await assert.rejects(failing.complete({ prompt: 'hi' }), (error) => error.status === 502)

  const malformed = createAiProvider(configured, async () => Response.json({ choices: [] }))
  await assert.rejects(malformed.complete({ prompt: 'hi' }), (error) => error.status === 502)

  const notJson = createAiProvider(configured, async () => new Response('not json'))
  await assert.rejects(notJson.complete({ prompt: 'hi' }), (error) => error.status === 502)
})
