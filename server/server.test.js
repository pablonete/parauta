import assert from 'node:assert/strict'
import test from 'node:test'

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
