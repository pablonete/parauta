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
  await withServer({ tokenProvider, demo: false }, async (base) => {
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
  await withServer({ tokenProvider, demo: false }, async (base) => {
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

test('demo mode serves synthetic notebooks without a token', async () => {
  const tokenProvider = async () => {
    throw new Error('token must not be requested in demo mode')
  }
  await withServer({ tokenProvider, demo: true }, async (base) => {
    assert.deepEqual(await (await fetch(`${base}/api/mode`)).json(), { demo: true })
    assert.deepEqual(await (await fetch(`${base}/api/auth/status`)).json(), {
      authenticated: true,
    })
    const notebooks = await (await fetch(`${base}/api/notebooks`)).json()
    assert.ok(notebooks.length > 0)
    const notebook = await (await fetch(`${base}/api/notebooks/${notebooks[0].id}`)).json()
    assert.ok(notebook.issues.length > 0)
    const issue = await (
      await fetch(`${base}/api/notebooks/${notebooks[0].id}/issues/${notebook.issues[0].number}`)
    ).json()
    assert.ok(Array.isArray(issue.comments))
    const missing = await fetch(`${base}/api/notebooks/demo/nope`)
    assert.equal(missing.status, 404)
  })
})

test('notebooks are not served outside demo mode', async () => {
  await withServer({ demo: false }, async (base) => {
    assert.deepEqual(await (await fetch(`${base}/api/mode`)).json(), { demo: false })
    assert.equal((await fetch(`${base}/api/notebooks`)).status, 501)
  })
})

test('malformed notebook URLs do not crash the server', async () => {
  await withServer({ demo: true }, async (base) => {
    assert.equal((await fetch(`${base}/api/notebooks/%`)).status, 400)
    assert.equal((await fetch(`${base}/api/notebooksfoo`)).status, 404)
    assert.equal((await fetch(`${base}/api/health`)).status, 200)
  })
})
