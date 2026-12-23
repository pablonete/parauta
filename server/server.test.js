import assert from 'node:assert/strict'
import test from 'node:test'

import { createTokenProvider, GitHubTokenError } from './github-token.js'
import { createServer } from './server.js'

test('health endpoint responds with status ok', async () => {
  const server = createServer()
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const address = server.address()

  try {
    const response = await fetch(`http://127.0.0.1:${address.port}/api/health`)
    assert.equal(response.status, 200)
    assert.deepEqual(await response.json(), { status: 'ok' })
  } finally {
    await new Promise((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    )
  }
})

test('does not serve files outside the build directory', async () => {
  const server = createServer()
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const address = server.address()

  try {
    const response = await fetch(
      `http://127.0.0.1:${address.port}/..%2Fpackage.json`,
    )
    assert.equal(response.status, 404)
  } finally {
    await new Promise((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    )
  }
})

async function withServer(options, callback) {
  const server = createServer(options)
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  try {
    await callback(`http://127.0.0.1:${server.address().port}`)
  } finally {
    await new Promise((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    )
  }
}

test('auth status reports the token exists without exposing it', async () => {
  const tokenProvider = async () => 'secret-token'
  await withServer({ tokenProvider }, async (base) => {
    const response = await fetch(`${base}/api/auth/status`)
    const text = await response.text()
    assert.deepEqual(JSON.parse(text), { authenticated: true })
    assert.ok(!text.includes('secret-token'))
  })
})

test('auth status reports unauthenticated when gh has no token', async () => {
  const run = (_command, _args, _options, callback) =>
    callback(new Error('not logged in'), '', 'secret stderr')
  const tokenProvider = createTokenProvider({ run })
  await withServer({ tokenProvider }, async (base) => {
    const response = await fetch(`${base}/api/auth/status`)
    assert.deepEqual(await response.json(), { authenticated: false })
  })
})

test('token provider runs gh auth token and trims the output', async () => {
  let call
  const run = (command, args, _options, callback) => {
    call = [command, args]
    callback(null, 'abc123\n', '')
  }
  assert.equal(await createTokenProvider({ run })(), 'abc123')
  assert.deepEqual(call, ['gh', ['auth', 'token']])
})

test('token provider errors never include command output', async () => {
  const run = (_command, _args, _options, callback) =>
    callback(new Error('boom secret'), 'secret-out', 'secret-err')
  await assert.rejects(createTokenProvider({ run })(), (error) => {
    assert.ok(error instanceof GitHubTokenError)
    assert.ok(!error.message.includes('secret'))
    return true
  })
})
