// @vitest-environment node

import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import http from 'node:http'

import { test } from 'vitest'

import { createAttachmentPoster, parseAttachments } from './attachments.js'
import { createGitHubClient } from './github-client.js'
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
  const server = createServer({ accessToken: false, ...options })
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
  const tokenProvider = createTokenProvider({ run, env: {} })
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
  assert.equal(await createTokenProvider({ run, env: {} })(), 'abc123')
  assert.deepEqual(call, ['gh', ['auth', 'token']])
})

test('token provider prefers GH_TOKEN, then GITHUB_TOKEN, without running gh', async () => {
  const run = () => assert.fail('gh must not run when an env token is set')
  const both = createTokenProvider({ run, env: { GH_TOKEN: ' a ', GITHUB_TOKEN: 'b' } })
  assert.equal(await both(), 'a')
  assert.equal(await createTokenProvider({ run, env: { GITHUB_TOKEN: 'b' } })(), 'b')
})

test('token provider errors never include command output', async () => {
  const run = (_command, _args, _options, callback) =>
    callback(new Error('boom secret'), 'secret-out', 'secret-err')
  await assert.rejects(createTokenProvider({ run, env: {} })(), (error) => {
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
    const comments = await (
      await fetch(`${base}/api/notebooks/${notebooks[0].id}/issues/${notebook.issues[0].number}/comments`)
    ).json()
    assert.equal(comments[0].author, 'demo-gardener')
    const missing = await fetch(`${base}/api/notebooks/demo/nope`)
    assert.equal(missing.status, 404)
  })
})

test('lists the GitHub repositories as notebooks outside demo mode', async () => {
  const { calls, fetchImpl } = fakeGitHub({
    'GET /user/repos': [
      { full_name: 'o/a', name: 'a', description: null, open_issues_count: 3 },
      { full_name: 'o/b', name: 'b', description: 'B', has_issues: false },
      { full_name: 'o/c', name: 'c', description: 'C', disabled: true },
    ],
  })
  const options = { tokenProvider: async () => 't', fetchImpl, demo: false, accessToken: 'k' }
  await withServer(options, async (base) => {
    assert.deepEqual(await (await fetch(`${base}/api/mode`)).json(), { demo: false })
    assert.equal(await rawRequest(base, { path: '/api/notebooks' }), 401)
    assert.equal(calls.length, 0)
    const response = await fetch(`${base}/api/notebooks`, {
      headers: { authorization: 'Bearer k' },
    })
    assert.deepEqual(await response.json(), [
      { id: 'o/a', name: 'o/a', description: null, issueCount: null, topics: [] },
    ])
    assert.equal(
      await rawRequest(base, { path: '/api/notebooks/o/a/issues/1', headers: { authorization: 'Bearer k' } }),
      501,
    )
    assert.equal(
      await rawRequest(base, { path: '/api/notebooks/../a', headers: { authorization: 'Bearer k' } }),
      400,
    )
  })
})

test('looks up a single repository as a notebook outside demo mode', async () => {
  const { calls, fetchImpl } = fakeGitHub({
    'GET /repos/o/a': { full_name: 'o/a', description: 'A', topics: ['parauta-plugin-diagram'] },
    'GET /repos/o/b': { full_name: 'o/b', has_issues: false },
  })
  const options = { tokenProvider: async () => 't', fetchImpl, demo: false, accessToken: 'k' }
  await withServer(options, async (base) => {
    const headers = { authorization: 'Bearer k' }
    assert.equal(await rawRequest(base, { path: '/api/notebooks/o/a' }), 401)
    assert.equal(calls.length, 0)
    const found = await fetch(`${base}/api/notebooks/o/a`, { headers })
    assert.deepEqual(await found.json(), {
      id: 'o/a',
      name: 'o/a',
      description: 'A',
      issueCount: null,
      topics: ['parauta-plugin-diagram'],
    })
    assert.equal((await fetch(`${base}/api/notebooks/o/b`, { headers })).status, 404)
  })
})

test('looks up repositories named issues or comments as notebooks', async () => {
  const { calls, fetchImpl } = fakeGitHub({
    'GET /repos/o/issues': { full_name: 'o/issues', description: 'Issue tracker' },
    'GET /repos/o/comments': { full_name: 'o/comments', description: 'Comment tool' },
  })
  await withServer(
    { tokenProvider: async () => 't', fetchImpl, demo: false, accessToken: 'k' },
    async (base) => {
      const headers = { authorization: 'Bearer k' }
      const issueRepo = await fetch(`${base}/api/notebooks/o/issues`, { headers })
      const commentRepo = await fetch(`${base}/api/notebooks/o/comments`, { headers })
      assert.deepEqual(await issueRepo.json(), {
        id: 'o/issues',
        name: 'o/issues',
        description: 'Issue tracker',
        issueCount: null,
        topics: [],
      })
      assert.deepEqual(await commentRepo.json(), {
        id: 'o/comments',
        name: 'o/comments',
        description: 'Comment tool',
        issueCount: null,
        topics: [],
      })
      assert.deepEqual(
        calls.map((call) => new URL(call.url).pathname),
        ['/repos/o/issues', '/repos/o/comments'],
      )
    },
  )
})

test('serves the open issues of a notebook with labels and assignee outside demo mode', async () => {
  const { calls, fetchImpl } = fakeGitHub({
    'GET /repos/o/a/issues': [
      {
        number: 4,
        title: 'Page',
        state: 'open',
        labels: [{ name: 'bug', color: 'd73a4a' }],
        assignee: { login: 'u', avatar_url: 'https://example.com/u.png' },
        updated_at: '2026-01-02T00:00:00Z',
      },
    ],
  })

  const options = { tokenProvider: async () => 't', fetchImpl, demo: false, accessToken: 'k' }
  await withServer(options, async (base) => {
    assert.equal(await rawRequest(base, { path: '/api/notebooks/o/a/issues' }), 401)
    const response = await fetch(`${base}/api/notebooks/o/a/issues`, {
      headers: { authorization: 'Bearer k' },
    })
    const issues = await response.json()
    assert.deepEqual(issues[0].labels, [{ name: 'bug', color: 'd73a4a' }])
    assert.deepEqual(issues[0].assignee, {
      login: 'u',
      avatarUrl: 'https://example.com/u.png',
    })
    const query = new URL(calls[0].url).searchParams
    assert.equal(query.get('sort'), 'updated')
    assert.equal(query.get('direction'), 'desc')
  })
})

test('serves issue comments outside demo mode behind the access guard', async () => {
  const { calls, fetchImpl } = fakeGitHub({
    'GET /repos/o/a/issues/4/comments': [
      { id: 8, body: 'A note', user: { login: 'u' }, created_at: '2026-01-03T00:00:00Z' },
    ],
  })
  await withServer(
    { demo: false, tokenProvider: async () => 't', fetchImpl, accessToken: 'k' },
    async (base) => {
      assert.equal(await rawRequest(base, { path: '/api/notebooks/o/a/issues/4/comments' }), 401)
      const response = await fetch(`${base}/api/notebooks/o/a/issues/4/comments`, {
        headers: { authorization: 'Bearer k' },
      })
      const comments = await response.json()
      assert.equal(comments[0].id, 8)
      assert.equal(comments[0].author, 'u')
      assert.equal(comments[0].body, 'A note')
      assert.equal(comments[0].createdAt, '2026-01-03T00:00:00Z')
      assert.equal(new URL(calls[0].url).pathname, '/repos/o/a/issues/4/comments')
    },
  )
})

test('lists recent issues, skipping pull requests, outside demo mode', async () => {
  const { fetchImpl } = fakeGitHub({
    'GET /issues': [
      { number: 3, title: 'PR', pull_request: {}, repository: { full_name: 'o/a' } },
      { number: 2, title: 'Newer', updated_at: 'U2', repository: { full_name: 'o/a' } },
      { number: 1, title: 'Older', updated_at: 'U1', repository: { full_name: 'o/b' } },
    ],
  })
  const options = { tokenProvider: async () => 't', fetchImpl, demo: false, accessToken: 'k' }
  await withServer(options, async (base) => {
    assert.equal(await rawRequest(base, { path: '/api/recent-issues' }), 401)
    const response = await fetch(`${base}/api/recent-issues`, {
      headers: { authorization: 'Bearer k' },
    })
    assert.deepEqual(await response.json(), [
      { notebookId: 'o/a', notebookName: 'o/a', number: 2, title: 'Newer', updatedAt: 'U2' },
      { notebookId: 'o/b', notebookName: 'o/b', number: 1, title: 'Older', updatedAt: 'U1' },
    ])
  })
})

test('malformed notebook URLs do not crash the server', async () => {
  await withServer({ demo: true }, async (base) => {
    assert.equal((await fetch(`${base}/api/notebooks/%`)).status, 400)
    assert.equal((await fetch(`${base}/api/notebooksfoo`)).status, 404)
    assert.equal((await fetch(`${base}/api/health`)).status, 200)
  })
})

function withApiServer(options, callback) {
  return withServer({ demo: false, ...options }, callback)
}

const jsonHeaders = { 'content-type': 'application/json' }

function fakeGitHub(routes) {
  const calls = []
  const fetchImpl = async (url, options) => {
    calls.push({ url, options })
    const key = `${options.method} ${new URL(url).pathname}`
    const result = routes[key]
    if (!result) return new Response('{}', { status: 404 })
    return new Response(JSON.stringify(result), { status: 200 })
  }
  return { calls, fetchImpl }
}

test('lists issues without pull requests and without exposing the token', async () => {
  const { calls, fetchImpl } = fakeGitHub({
    'GET /repos/o/r/issues': [
      { number: 1, title: 'A', body: null, state: 'open', user: { login: 'u' }, comments: 2 },
      { number: 2, title: 'PR', pull_request: {} },
    ],
  })
  const tokenProvider = async () => 'secret-token'
  await withApiServer({ tokenProvider, fetchImpl }, async (base) => {
    const response = await fetch(`${base}/api/repos/o/r/issues`)
    const text = await response.text()
    const issues = JSON.parse(text)
    assert.equal(issues.length, 1)
    assert.equal(issues[0].title, 'A')
    assert.equal(issues[0].body, '')
    assert.equal(issues[0].commentCount, 2)
    assert.ok(!text.includes('secret-token'))
    assert.equal(calls[0].options.headers.authorization, 'Bearer secret-token')
  })
})

test('creates a comment through the GitHub API', async () => {
  const { calls, fetchImpl } = fakeGitHub({
    'POST /repos/o/r/issues/3/comments': { id: 9, body: 'hi', user: { login: 'u' } },
  })
  await withApiServer({ tokenProvider: async () => 't', fetchImpl }, async (base) => {
    const response = await fetch(`${base}/api/repos/o/r/issues/3/comments`, {
      method: 'POST',
      headers: jsonHeaders,
      body: JSON.stringify({ body: 'hi' }),
    })
    assert.equal(response.status, 201)
    assert.equal((await response.json()).id, 9)
    assert.deepEqual(JSON.parse(calls[0].options.body), { body: 'hi' })

    const empty = await fetch(`${base}/api/repos/o/r/issues/3/comments`, {
      method: 'POST',
      headers: jsonHeaders,
      body: JSON.stringify({ body: ' ' }),
    })
    assert.equal(empty.status, 400)
  })
})

test('maps missing token and GitHub errors to HTTP statuses', async () => {
  const { fetchImpl } = fakeGitHub({})
  const failing = async () => {
    throw new GitHubTokenError('No GitHub token available.')
  }
  await withApiServer({ tokenProvider: failing, fetchImpl }, async (base) => {
    const response = await fetch(`${base}/api/repos/o/r/issues`)
    assert.equal(response.status, 502)
    assert.deepEqual(await response.json(), {
      error: 'No GitHub token available.',
      code: 'github_auth',
    })
  })
  const rejecting = async () => new Response('{}', { status: 401 })
  const options = { tokenProvider: async () => 't', fetchImpl: rejecting, demo: false, accessToken: 'k' }
  await withServer(options, async (base) => {
    const response = await fetch(`${base}/api/notebooks`, { headers: { authorization: 'Bearer k' } })
    assert.equal(response.status, 502)
    assert.equal((await response.json()).code, 'github_auth')
  })
  await withApiServer({ tokenProvider: async () => 't', fetchImpl }, async (base) => {
    assert.equal((await fetch(`${base}/api/repos/o/r/issues/5`)).status, 404)
  })
})

function rawRequest(base, { method = 'GET', path, headers = {}, body }) {
  return new Promise((resolve, reject) => {
    const url = new URL(base)
    const request = http.request(
      { host: url.hostname, port: url.port, method, path, headers },
      (response) => {
        response.resume()
        response.on('end', () => resolve(response.statusCode))
      },
    )
    request.on('error', reject)
    request.end(body)
  })
}

test('a malformed request path does not crash the server', async () => {
  await withApiServer({}, async (base) => {
    assert.equal(await rawRequest(base, { path: '//' }), 400)
    assert.equal((await fetch(`${base}/api/health`)).status, 200)
  })
})

test('rejects cross-site writes and unexpected hosts', async () => {
  const { calls, fetchImpl } = fakeGitHub({
    'POST /repos/o/r/issues/3/comments': { id: 9 },
    'GET /repos/o/r/issues': [],
  })
  await withApiServer({ tokenProvider: async () => 't', fetchImpl }, async (base) => {
    const path = '/api/repos/o/r/issues/3/comments'
    const body = JSON.stringify({ body: 'hi' })
    const post = (headers) => rawRequest(base, { method: 'POST', path, headers, body })

    assert.equal(await post({ 'content-type': 'text/plain' }), 415)
    assert.equal(
      await post({ ...jsonHeaders, origin: 'https://evil.example' }),
      403,
    )
    assert.equal(await post({ ...jsonHeaders, host: 'evil.example' }), 403)
    assert.equal(
      await rawRequest(base, {
        path: '/api/repos/o/r/issues',
        headers: { host: 'evil.example' },
      }),
      403,
    )
    assert.equal(calls.length, 0)
    assert.equal(await post({ ...jsonHeaders, origin: base }), 201)
  })
})

test('allowed hosts are configurable', async () => {
  const { fetchImpl } = fakeGitHub({ 'GET /repos/o/r/issues': [] })
  await withApiServer(
    { tokenProvider: async () => 't', fetchImpl, allowedHosts: ['parauta.example.com'] },
    async (base) => {
      const path = '/api/repos/o/r/issues'
      assert.equal(await rawRequest(base, { path }), 403)
      assert.equal(
        await rawRequest(base, { path, headers: { host: 'parauta.example.com' } }),
        200,
      )
    },
  )
})

test('maps request and GitHub failures to the documented statuses', async () => {
  const post = (base, body, path = '/api/repos/o/r/issues/3/comments') =>
    fetch(`${base}${path}`, { method: 'POST', headers: jsonHeaders, body })
  const ok = { tokenProvider: async () => 't', fetchImpl: fakeGitHub({}).fetchImpl }

  await withApiServer(ok, async (base) => {
    assert.equal((await post(base, 'null')).status, 400)
    assert.equal((await post(base, '{bad')).status, 400)
    assert.equal((await post(base, JSON.stringify({ body: 'x'.repeat(1_100_000) }))).status, 413)
    assert.equal((await post(base, '{}', '/api/repos/o/r/issues')).status, 400)
    assert.equal((await fetch(`${base}/api/repos/o/r/issues/3`, { method: 'DELETE' })).status, 405)
    assert.equal((await fetch(`${base}/api/repos/o/r/issues?state=bogus`)).status, 400)
  })

  const unreachable = async () => {
    throw new TypeError('fetch failed')
  }
  await withApiServer({ ...ok, fetchImpl: unreachable }, async (base) => {
    assert.equal((await fetch(`${base}/api/repos/o/r/issues`)).status, 502)
  })

  const notJson = async () => new Response('<html>', { status: 200 })
  await withApiServer({ ...ok, fetchImpl: notJson }, async (base) => {
    assert.equal((await fetch(`${base}/api/repos/o/r/issues`)).status, 502)
  })
})

test('follows pagination, reads and creates issues, filters state', async () => {
  const seen = []
  const fetchImpl = async (url, options) => {
    const parsed = new URL(url)
    seen.push(`${options.method} ${parsed.pathname}${parsed.search}`)
    if (parsed.searchParams.get('page') === '2') {
      return new Response(JSON.stringify([{ number: 2, title: 'B' }]), { status: 200 })
    }
    if (parsed.pathname === '/repos/o/r/issues' && options.method === 'GET') {
      return new Response(JSON.stringify([{ number: 1, title: 'A' }]), {
        status: 200,
        headers: {
          link: '<https://api.github.com/repos/o/r/issues?state=all&per_page=100&page=2>; rel="next"',
        },
      })
    }
    if (parsed.pathname === '/repos/o/r/issues/7') {
      return new Response(JSON.stringify({ number: 7, pull_request: {} }), { status: 200 })
    }
    if (parsed.pathname === '/repos/o/r/issues/4/comments') {
      return new Response(JSON.stringify([{ id: 1, body: 'c' }]), { status: 200 })
    }
    return new Response(JSON.stringify({ number: 8, title: 'New' }), { status: 200 })
  }
  await withApiServer({ tokenProvider: async () => 't', fetchImpl }, async (base) => {
    const list = await (await fetch(`${base}/api/repos/o/r/issues?state=all`)).json()
    assert.deepEqual(list.map((issue) => issue.number), [1, 2])
    assert.ok(seen[0].includes('state=all'))
    assert.equal((await fetch(`${base}/api/repos/o/r/issues/7`)).status, 404)
    const comments = await (await fetch(`${base}/api/repos/o/r/issues/4/comments`)).json()
    assert.equal(comments[0].body, 'c')
    const created = await fetch(`${base}/api/repos/o/r/issues`, {
      method: 'POST',
      headers: jsonHeaders,
      body: JSON.stringify({ title: 'New' }),
    })
    assert.equal(created.status, 201)
    assert.equal((await created.json()).title, 'New')
  })
})

test('demo mode never reaches the token provider or GitHub', async () => {
  const forbidden = async () => {
    throw new Error('must not be called in demo mode')
  }
  await withServer({ demo: true, tokenProvider: forbidden, fetchImpl: forbidden }, async (base) => {
    const path = '/api/repos/o/r/issues'
    assert.equal((await fetch(`${base}${path}`)).status, 501)
    const post = await fetch(`${base}${path}/3/comments`, {
      method: 'POST',
      headers: jsonHeaders,
      body: JSON.stringify({ body: 'hi' }),
    })
    assert.equal(post.status, 501)
  })
})

test('allowed hosts ignore empty entries and match host:port entries', async () => {
  const { fetchImpl } = fakeGitHub({ 'GET /repos/o/r/issues': [] })
  const path = '/api/repos/o/r/issues'
  await withApiServer(
    { tokenProvider: async () => 't', fetchImpl, allowedHosts: ['a.example.com:8080'] },
    async (base) => {
      const get = (host) => rawRequest(base, { path, headers: { host } })
      assert.equal(await get('a.example.com:8080'), 200)
      assert.equal(await get('a.example.com:9999'), 403)
    },
  )
})

test('a null JSON response from GitHub maps to 502', async () => {
  const fetchImpl = async () => new Response('null', { status: 200 })
  await withApiServer({ tokenProvider: async () => 't', fetchImpl }, async (base) => {
    assert.equal((await fetch(`${base}/api/repos/o/r/issues/3`)).status, 502)
  })
})

test('revalidates cached reads with ETag and reuses the cached body on 304', async () => {
  const seen = []
  const fetchImpl = async (url, options) => {
    seen.push(options.headers['if-none-match'])
    if (options.headers['if-none-match'] === '"v1"') {
      return new Response(null, { status: 304 })
    }
    return new Response(JSON.stringify([{ number: 1, title: 'A' }]), {
      status: 200,
      headers: { etag: '"v1"' },
    })
  }
  await withApiServer({ tokenProvider: async () => 't', fetchImpl }, async (base) => {
    for (let i = 0; i < 2; i += 1) {
      const issues = await (await fetch(`${base}/api/repos/o/r/issues`)).json()
      assert.equal(issues[0].title, 'A')
    }
    assert.deepEqual(seen, [undefined, '"v1"'])
  })
})

test('reports GitHub rate limits as 429 with Retry-After and stops calling GitHub', async () => {
  let calls = 0
  const fetchImpl = async () => {
    calls += 1
    return new Response('{}', {
      status: 403,
      headers: { 'x-ratelimit-remaining': '0', 'retry-after': '30' },
    })
  }
  await withApiServer({ tokenProvider: async () => 't', fetchImpl }, async (base) => {
    for (let i = 0; i < 2; i += 1) {
      const response = await fetch(`${base}/api/repos/o/r/issues`)
      assert.equal(response.status, 429)
      assert.ok(Number(response.headers.get('retry-after')) > 0)
    }
    assert.equal(calls, 1)
  })
})

test('plain 403 without rate-limit signals is not treated as a rate limit', async () => {
  const fetchImpl = async () => new Response('{}', { status: 403 })
  await withApiServer({ tokenProvider: async () => 't', fetchImpl }, async (base) => {
    assert.equal((await fetch(`${base}/api/repos/o/r/issues`)).status, 502)
  })
})

function clientWith(fetchImpl, { token = 't', now = () => 0 } = {}) {
  return createGitHubClient({ tokenProvider: async () => token, fetchImpl, now })
}

const comment = (id) => ({ id, body: 'c' })

test('does not cache a full last page, so later pages are found', async () => {
  let total = 100
  const fetchImpl = async (url, options) => {
    const page = Number(new URL(url).searchParams.get('page') ?? 1)
    const all = Array.from({ length: total }, (_, i) => comment(i))
    const items = all.slice((page - 1) * 100, page * 100)
    const etag = `"p${page}-${items.length}"`
    if (options.headers['if-none-match'] === etag) {
      return new Response(null, { status: 304 })
    }
    const headers = { etag }
    if (total > page * 100) {
      headers.link = `<https://api.github.com/repos/o/r/issues/1/comments?per_page=100&page=${page + 1}>; rel="next"`
    }
    return new Response(JSON.stringify(items), { status: 200, headers })
  }
  const client = clientWith(fetchImpl)
  assert.equal((await client.listComments('o', 'r', 1)).length, 100)
  total = 105
  assert.equal((await client.listComments('o', 'r', 1)).length, 105)
})

test('serves cached reads without calling GitHub while rate limited, then resumes', async () => {
  let time = 0
  let calls = 0
  let limited = false
  const fetchImpl = async (url, options) => {
    calls += 1
    if (limited) {
      return new Response('{}', { status: 429, headers: { 'retry-after': '30' } })
    }
    if (options.headers['if-none-match']) return new Response(null, { status: 304 })
    return new Response(JSON.stringify({ number: 1, title: 'A' }), {
      status: 200,
      headers: { etag: '"v"' },
    })
  }
  const client = clientWith(fetchImpl, { now: () => time })
  await client.getIssue('o', 'r', 1)
  limited = true
  assert.equal((await client.getIssue('o', 'r', 1)).title, 'A')
  assert.equal(calls, 2)
  await assert.rejects(client.getIssue('o', 'r', 2), { status: 429 })
  assert.equal(calls, 2)
  time = 10_000
  assert.equal((await client.getIssue('o', 'r', 1)).title, 'A')
  await assert.rejects(client.getIssue('o', 'r', 2), { status: 429 })
  assert.equal(calls, 2)
  time = 31_000
  limited = false
  assert.equal((await client.getIssue('o', 'r', 1)).title, 'A')
  assert.equal(calls, 3)
})

test('cache entries are isolated per token', async () => {
  const seen = []
  const fetchImpl = async (url, options) => {
    seen.push(options.headers['if-none-match'])
    return new Response(JSON.stringify({ number: 1 }), {
      status: 200,
      headers: { etag: '"v"' },
    })
  }
  await clientWith(fetchImpl, { token: 'a' }).getIssue('o', 'r', 1)
  const shared = createGitHubClient({ tokenProvider: tokens(['a', 'b', 'b']), fetchImpl })
  await shared.getIssue('o', 'r', 1)
  await shared.getIssue('o', 'r', 1)
  await shared.getIssue('o', 'r', 1)
  assert.deepEqual(seen, [undefined, undefined, undefined, '"v"'])
})

function tokens(list) {
  let i = 0
  return async () => list[Math.min(i++, list.length - 1)]
}

test('evicts the least recently used cache entry beyond the bound', async () => {
  const seen = {}
  const fetchImpl = async (url, options) => {
    seen[url] = options.headers['if-none-match']
    return new Response(JSON.stringify({ number: 1 }), {
      status: 200,
      headers: { etag: '"v"' },
    })
  }
  const client = clientWith(fetchImpl)
  for (let n = 1; n <= 501; n += 1) await client.getIssue('o', 'r', n)
  await client.getIssue('o', 'r', 1)
  await client.getIssue('o', 'r', 501)
  assert.equal(seen['https://api.github.com/repos/o/r/issues/1'], undefined)
  assert.equal(seen['https://api.github.com/repos/o/r/issues/501'], '"v"')
})

const ownerKey = 'owner-key'

test('token-backed endpoints require the owner access token', async () => {
  const { calls, fetchImpl } = fakeGitHub({ 'GET /repos/o/r/issues': [] })
  const tokenProvider = async () => 't'
  const options = { tokenProvider, fetchImpl, demo: false, accessToken: ownerKey }
  await withServer(options, async (base) => {
    for (const path of ['/api/repos/o/r/issues', '/api/auth/status']) {
      assert.equal(await rawRequest(base, { path }), 401)
      assert.equal(
        await rawRequest(base, { path, headers: { authorization: 'Bearer wrong' } }),
        401,
      )
      assert.equal(
        await rawRequest(base, { path, headers: { authorization: `Bearer ${ownerKey}!` } }),
        401,
      )
    }
    assert.equal(calls.length, 0)
    const headers = { authorization: `Bearer ${ownerKey}` }
    assert.equal(await rawRequest(base, { path: '/api/repos/o/r/issues', headers }), 200)
    assert.equal(await rawRequest(base, { path: '/api/auth/status', headers }), 200)
    assert.equal((await fetch(`${base}/api/health`)).status, 200)
    assert.equal((await fetch(`${base}/api/mode`)).status, 200)
  })
})

test('without a configured access token the guard fails closed', async () => {
  const { calls, fetchImpl } = fakeGitHub({ 'GET /repos/o/r/issues': [] })
  const options = { tokenProvider: async () => 't', fetchImpl, demo: false, accessToken: '' }
  await withServer(options, async (base) => {
    assert.equal(await rawRequest(base, { path: '/api/repos/o/r/issues' }), 503)
    assert.equal(await rawRequest(base, { path: '/api/auth/status' }), 503)
    assert.equal(calls.length, 0)
  })
})

test('demo mode needs no access token', async () => {
  await withServer({ demo: true, accessToken: ownerKey }, async (base) => {
    assert.equal((await fetch(`${base}/api/notebooks`)).status, 200)
    assert.deepEqual(await (await fetch(`${base}/api/auth/status`)).json(), { authenticated: true })
  })
})

const pngBase64 = Buffer.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]).toString('base64')

function fakeCommentStore({
  failAfterCreate = false,
  failBeforeCreate = false,
  partial = false,
  existing = 0,
} = {}) {
  const comments = Array.from({ length: existing }, (_, index) => ({
    id: 1000 + index,
    body: `old ${index}`,
  }))
  const ghCalls = []
  let nextId = 1
  const fetchImpl = async (url, options) => {
    const parsed = new URL(url)
    if (parsed.pathname === '/repos/o/r/issues/3/comments' && options.method === 'GET') {
      const perPage = Number(parsed.searchParams.get('per_page') ?? 30)
      const page = Number(parsed.searchParams.get('page') ?? 1)
      const lastPage = Math.max(1, Math.ceil(comments.length / perPage))
      const at = (n) => `<${parsed.origin}${parsed.pathname}?per_page=${perPage}&page=${n}>`
      const links = []
      if (page < lastPage) links.push(`${at(page + 1)}; rel="next"`, `${at(lastPage)}; rel="last"`)
      return new Response(JSON.stringify(comments.slice((page - 1) * perPage, page * perPage)), {
        status: 200,
        headers: links.length ? { link: links.join(', ') } : {},
      })
    }
    const removal = /^\/repos\/o\/r\/issues\/comments\/(\d+)$/.exec(parsed.pathname)
    if (removal && options.method === 'DELETE') {
      const index = comments.findIndex((comment) => String(comment.id) === removal[1])
      if (index >= 0) comments.splice(index, 1)
      return new Response(null, { status: 204 })
    }
    return new Response('{}', { status: 404 })
  }
  const runGh = async (args, { token }) => {
    const bodyFile = args[args.indexOf('--body-file') + 1]
    const body = readFileSync(bodyFile, 'utf8')
    ghCalls.push({ args, token, body })
    if (failBeforeCreate) throw new Error('gh failed')
    // Like gh: a reference to an attached file is rewritten in place, other
    // attached files are appended.
    const files = args
      .filter((_, index) => args[index - 1] === '--attach')
      .map((arg) => arg.split('#')[0])
    const kept = partial ? files.slice(0, 1) : files
    let text = body
    const appended = []
    for (const file of kept) {
      if (text.includes(`](${file})`)) text = text.replace(`](${file})`, '](https://x/y.png)')
      else appended.push('![i](https://x/y.png)')
    }
    comments.push({ id: nextId++, body: `${text}\n\n${appended.join('\n')}` })
    if (failAfterCreate || partial) throw new Error('gh failed')
  }
  return { comments, ghCalls, fetchImpl, runGh }
}

const postWithImages = (base, extra = {}) =>
  fetch(`${base}/api/repos/o/r/issues/3/comments/images`, {
    method: 'POST',
    headers: jsonHeaders,
    body: JSON.stringify({
      body: 'Look',
      requestId: 'request-0001',
      attachments: [{ contentType: 'image/png', data: pngBase64, alt: 'A [x](y) #1' }],
      ...extra,
    }),
  })

test('posts a comment with images through gh and never duplicates on retry', async () => {
  const store = fakeCommentStore()
  await withApiServer({ tokenProvider: async () => 't', ...store }, async (base) => {
    const first = await postWithImages(base)
    assert.equal(first.status, 201)
    const retry = await postWithImages(base)
    assert.equal(retry.status, 200)
    assert.equal(store.comments.length, 1)
    assert.equal(store.ghCalls.length, 1)
    const { args, token } = store.ghCalls[0]
    assert.equal(token, 't')
    assert.deepEqual(args.slice(0, 5), ['issue', 'comment', '3', '--repo', 'o/r'])
    assert.ok(args.some((arg) => /^[\w-]+-1\.png#A x y 1$/.test(arg)))
    assert.ok(!args.includes('--body'))
    assert.ok(store.ghCalls[0].body.includes('parauta-request:request-0001:'))
  })
})

test('a failure after the comment was created is reported as success', async () => {
  const store = fakeCommentStore({ failAfterCreate: true })
  await withApiServer({ tokenProvider: async () => 't', ...store }, async (base) => {
    assert.equal((await postWithImages(base)).status, 201)
    assert.equal(store.comments.length, 1)
  })
})

test('a failed upload is a retryable error that creates nothing', async () => {
  const store = fakeCommentStore({ failBeforeCreate: true })
  await withApiServer({ tokenProvider: async () => 't', ...store }, async (base) => {
    const response = await postWithImages(base)
    assert.equal(response.status, 502)
    assert.ok(!JSON.stringify(await response.json()).includes('gh failed'))
    assert.equal(store.comments.length, 0)
  })
})

test('concurrent submissions with the same requestId post once', async () => {
  const store = fakeCommentStore()
  await withApiServer({ tokenProvider: async () => 't', ...store }, async (base) => {
    const responses = await Promise.all([postWithImages(base), postWithImages(base)])
    assert.deepEqual(responses.map((r) => r.status).sort(), [201, 201])
    assert.equal(store.comments.length, 1)
  })
})

test('rejects invalid attachments before calling gh', async () => {
  const store = fakeCommentStore()
  await withApiServer({ tokenProvider: async () => 't', ...store }, async (base) => {
    const bad = [
      { requestId: 'x' },
      { body: 'x'.repeat(60_001) },
      { attachments: [{ contentType: 'constructor', data: pngBase64 }] },
      { attachments: [{ contentType: '__proto__', data: pngBase64 }] },
      { attachments: [{ contentType: 'toString', data: pngBase64 }] },
      { attachments: [] },
      { attachments: [{ contentType: 'text/html', data: pngBase64 }] },
      { attachments: [{ contentType: 'image/png', data: 'not base64!' }] },
      { attachments: [{ contentType: 'image/png', data: Buffer.from('hello').toString('base64') }] },
    ]
    for (const extra of bad) {
      assert.equal((await postWithImages(base, extra)).status, 400)
    }
    assert.equal(store.ghCalls.length, 0)
  })
})

const twoImages = [
  { contentType: 'image/png', data: pngBase64 },
  { contentType: 'image/png', data: pngBase64 },
]

test('a partial upload is removed instead of reported as success', async () => {
  const store = fakeCommentStore({ partial: true })
  await withApiServer({ tokenProvider: async () => 't', ...store }, async (base) => {
    const response = await postWithImages(base, { attachments: twoImages })
    assert.equal(response.status, 502)
    assert.equal(store.comments.length, 0)
  })
})

test('reports 501 and posts nothing when gh is not installed', async () => {
  const store = fakeCommentStore()
  const runGh = async () => {
    throw Object.assign(new Error('gh failed'), { code: 'ENOENT' })
  }
  await withApiServer({ tokenProvider: async () => 't', ...store, runGh }, async (base) => {
    const response = await postWithImages(base, { attachments: twoImages })
    assert.equal(response.status, 501)
    assert.equal(store.comments.length, 0)
  })
})

test('an incomplete comment left behind is replaced on retry', async () => {
  const partialStore = fakeCommentStore({ partial: true })
  const failingDelete = async (url, options) =>
    options.method === 'DELETE'
      ? new Response('{}', { status: 500 })
      : partialStore.fetchImpl(url, options)
  await withApiServer(
    { tokenProvider: async () => 't', fetchImpl: failingDelete, runGh: partialStore.runGh },
    async (base) => {
      assert.equal((await postWithImages(base, { attachments: twoImages })).status, 502)
      assert.equal(partialStore.comments.length, 1)
    },
  )
  const store = fakeCommentStore()
  store.comments.push(...partialStore.comments)
  await withApiServer({ tokenProvider: async () => 't', ...store }, async (base) => {
    assert.equal((await postWithImages(base, { attachments: twoImages })).status, 201)
    assert.equal(store.comments.length, 1)
    assert.equal(store.comments[0].body.match(/!\[/g).length, 2)
  })
})

test('finds the marker on issues with more comments than a full listing follows', async () => {
  const store = fakeCommentStore({ failAfterCreate: true, existing: 1500 })
  await withApiServer({ tokenProvider: async () => 't', ...store }, async (base) => {
    assert.equal((await postWithImages(base)).status, 201)
    assert.equal((await postWithImages(base)).status, 200)
    assert.equal(store.ghCalls.length, 1)
    assert.equal(store.comments.length, 1501)
  })
})

test('reusing a requestId with an edited draft is rejected', async () => {
  const store = fakeCommentStore()
  await withApiServer({ tokenProvider: async () => 't', ...store }, async (base) => {
    assert.equal((await postWithImages(base)).status, 201)
    assert.equal((await postWithImages(base, { body: 'Edited' })).status, 409)
    assert.equal(store.ghCalls.length, 1)
  })
})

test('a body that references image-1.png does not break the image count', async () => {
  const store = fakeCommentStore()
  await withApiServer({ tokenProvider: async () => 't', ...store }, async (base) => {
    const first = await postWithImages(base, { body: '![shot](image-1.png)' })
    assert.equal(first.status, 201)
    assert.equal((await postWithImages(base, { body: '![shot](image-1.png)' })).status, 200)
    assert.equal(store.ghCalls.length, 1)
    assert.equal(store.comments.length, 1)
  })
})

test('changing only the alt text of a reused requestId is rejected', async () => {
  const store = fakeCommentStore()
  await withApiServer({ tokenProvider: async () => 't', ...store }, async (base) => {
    assert.equal((await postWithImages(base)).status, 201)
    const attachments = [{ contentType: 'image/png', data: pngBase64, alt: 'Other' }]
    assert.equal((await postWithImages(base, { attachments })).status, 409)
  })
})

test('image comments are not available in demo mode', async () => {
  await withServer({ demo: true }, async (base) => {
    assert.equal((await postWithImages(base)).status, 501)
  })
})

test('enforces the attachment size and count limits', async () => {
  const store = fakeCommentStore()
  await withApiServer({ tokenProvider: async () => 't', ...store }, async (base) => {
    const big = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47]), Buffer.alloc(10 * 1024 * 1024)])
    const tooBig = [{ contentType: 'image/png', data: big.toString('base64') }]
    assert.equal((await postWithImages(base, { attachments: tooBig })).status, 413)
    const many = Array.from({ length: 11 }, () => ({ contentType: 'image/png', data: pngBase64 }))
    assert.equal((await postWithImages(base, { attachments: many })).status, 400)
    const huge = [{ contentType: 'image/png', data: 'A'.repeat(21 * 1024 * 1024) }]
    assert.equal((await postWithImages(base, { attachments: huge })).status, 413)
    assert.equal(store.ghCalls.length, 0)
  })
})

test('a failed confirmation lookup after posting is a retryable 502', async () => {
  const store = fakeCommentStore()
  let lookups = 0
  const fetchImpl = async (url, options) => {
    if (options.method === 'GET' && (lookups += 1) > 1) throw new TypeError('fetch failed')
    return store.fetchImpl(url, options)
  }
  await withApiServer(
    { tokenProvider: async () => 't', fetchImpl, runGh: store.runGh },
    async (base) => {
      const response = await postWithImages(base)
      assert.equal(response.status, 502)
      assert.equal(store.comments.length, 1)
    },
  )
  await withApiServer({ tokenProvider: async () => 't', ...store }, async (base) => {
    assert.equal((await postWithImages(base)).status, 200)
    assert.equal(store.ghCalls.length, 1)
  })
})

test('image comments map a rejected GitHub token to 502 github_auth', async () => {
  const rejecting = async () => new Response('{}', { status: 401 })
  await withApiServer({ tokenProvider: async () => 't', fetchImpl: rejecting }, async (base) => {
    const response = await postWithImages(base)
    assert.equal(response.status, 502)
    assert.equal((await response.json()).code, 'github_auth')
  })
  const noToken = async () => {
    throw new GitHubTokenError('No GitHub token available.')
  }
  await withApiServer({ tokenProvider: noToken }, async (base) => {
    const response = await postWithImages(base)
    assert.equal(response.status, 502)
    assert.equal((await response.json()).code, 'github_auth')
  })
})

// ETags that, like GitHub's, do not cover the Link header.
function withEtags(fetchImpl, { rateLimitWhen = () => false } = {}) {
  return async (url, options) => {
    const parsed = new URL(url)
    if (options.method !== 'GET' || !parsed.pathname.endsWith('/comments')) {
      return fetchImpl(url, options)
    }
    if (rateLimitWhen()) {
      return new Response('{}', { status: 429, headers: { 'retry-after': '60' } })
    }
    const response = await fetchImpl(url, options)
    const items = await response.clone().json()
    const etag = `"${parsed.searchParams.get('page') ?? 1}-${items.length}"`
    if (options.headers['if-none-match'] === etag) return new Response(null, { status: 304 })
    const headers = new Headers(response.headers)
    headers.set('etag', etag)
    return new Response(JSON.stringify(items), { status: 200, headers })
  }
}

test('the confirmation lookup is not served from a stale ETag cache', async () => {
  const store = fakeCommentStore({ failAfterCreate: true, existing: 200 })
  const fetchImpl = withEtags(store.fetchImpl)
  await withApiServer(
    { tokenProvider: async () => 't', fetchImpl, runGh: store.runGh },
    async (base) => {
      assert.equal((await postWithImages(base)).status, 201)
      assert.equal((await postWithImages(base)).status, 200)
      assert.equal(store.ghCalls.length, 1)
      assert.equal(store.comments.length, 201)
    },
  )
})

test('a rate-limited lookup never falls back to a cached list and reposts', async () => {
  const store = fakeCommentStore({ failAfterCreate: true })
  const fetchImpl = withEtags(store.fetchImpl, { rateLimitWhen: () => store.ghCalls.length > 0 })
  await withApiServer(
    { tokenProvider: async () => 't', fetchImpl, runGh: store.runGh },
    async (base) => {
      assert.equal((await postWithImages(base)).status, 502)
      for (let attempt = 0; attempt < 2; attempt += 1) {
        assert.notEqual((await postWithImages(base)).status, 201)
      }
      assert.equal(store.ghCalls.length, 1)
      assert.equal(store.comments.length, 1)
    },
  )
})

test('a rate limit on one user’s token does not block another user', async () => {
  let current = 'token-a'
  const seen = []
  const fetchImpl = async (url, options) => {
    seen.push(options.headers.authorization)
    if (options.headers.authorization === 'Bearer token-a') {
      return new Response('{}', { status: 429, headers: { 'retry-after': '30' } })
    }
    return new Response(JSON.stringify({ number: 1 }), { status: 200 })
  }
  const client = createGitHubClient({ tokenProvider: async () => current, fetchImpl, now: () => 0 })
  await assert.rejects(() => client.getIssue('o', 'r', 1), { status: 429 })
  await assert.rejects(() => client.getIssue('o', 'r', 1), { status: 429 })
  assert.deepEqual(seen, ['Bearer token-a'], 'the limited user is blocked without calling GitHub')

  current = 'token-b'
  assert.equal((await client.getIssue('o', 'r', 1)).number, 1)
  assert.equal(seen.at(-1), 'Bearer token-b')
})

function postersForTwoUsers() {
  const store = fakeCommentStore()
  const slowGh = async (args, options) => {
    await new Promise((resolve) => setTimeout(resolve, 20))
    return store.runGh(args, options)
  }
  const github = createGitHubClient({
    tokenProvider: async () => 'reader',
    fetchImpl: store.fetchImpl,
  })
  const post = createAttachmentPoster({ github, tokenProvider: async () => 'unused', runGh: slowGh })
  const input = {
    owner: 'o',
    repo: 'r',
    number: 3,
    body: 'Same text',
    requestId: 'request-0001',
    attachments: parseAttachments([{ contentType: 'image/png', data: pngBase64, alt: 'x' }]),
  }
  const as = (userId) => post({ ...input, userId, getToken: async () => `token-${userId}` })
  return { store, as }
}

test('users posting with the same requestId at the same time each get their own comment', async () => {
  const { store, as } = postersForTwoUsers()
  const [a, b] = await Promise.all([as('a'), as('b')])
  assert.equal(a.duplicate, false)
  assert.equal(b.duplicate, false)
  assert.notEqual(a.comment.id, b.comment.id)
  assert.deepEqual(store.ghCalls.map((call) => call.token).sort(), ['token-a', 'token-b'])
  assert.equal(store.comments.length, 2)

  const retry = await as('a')
  assert.equal(retry.duplicate, true)
  assert.equal(retry.comment.id, a.comment.id, 'a retry never returns another user’s comment')
  assert.equal(store.ghCalls.length, 2)
})

test('a later post by another user with the same requestId is not answered with the first user’s comment', async () => {
  const { store, as } = postersForTwoUsers()
  const a = await as('a')
  const b = await as('b')
  assert.equal(b.duplicate, false)
  assert.notEqual(b.comment.id, a.comment.id)
  assert.deepEqual(
    store.ghCalls.map((call) => call.token),
    ['token-a', 'token-b'],
  )
})

test('the single-user poster accepts comments carrying the pre-upgrade marker', async () => {
  const { store, as } = postersForTwoUsers()
  const first = await as('local')
  const legacy = store.comments.find((entry) => entry.id === first.comment.id)
  legacy.body = legacy.body.replace(/:[0-9a-f]{16} -->/, ' -->')
  assert.match(legacy.body, /request-0001:[0-9a-f]{16} -->/)
  const retry = await as('local')
  assert.equal(retry.duplicate, true)
  assert.equal(store.ghCalls.length, 1)
  const other = await as('b')
  assert.equal(other.duplicate, false, 'other users never match the old format')
})

function replyBackGitHub({ assignFails = false, timeline } = {}) {
  const calls = []
  let handedBack = false
  const fetchImpl = async (url, options) => {
    const { pathname } = new URL(url)
    calls.push(`${options.method} ${pathname}`)
    const json = (data, status = 200) => new Response(JSON.stringify(data), { status })
    if (pathname === '/user') return json({ login: 'me' })
    if (pathname === '/repos/o/r/issues/3/timeline') {
      return json(
        timeline ?? [
          { event: 'assigned', assignee: { login: 'alice' } },
          { event: 'unassigned', assignee: { login: 'alice' } },
          { event: 'assigned', assignee: { login: 'me' } },
        ],
      )
    }
    if (pathname === '/repos/o/r/issues/3' && options.method === 'GET') {
      return json({ number: 3, assignees: [{ login: handedBack ? 'alice' : 'me' }] })
    }
    if (pathname === '/repos/o/r/issues/3' && options.method === 'PATCH') {
      calls.push(options.body)
      if (!assignFails) handedBack = true
      if (assignFails === 'ignored') return json({ number: 3, assignees: [{ login: 'me' }] })
      return assignFails ? json({}, 500) : json({ number: 3, assignees: [{ login: 'Alice' }] })
    }
    if (pathname === '/repos/o/r/issues/3/comments') return json({ id: 9, body: 'hi' }, 201)
    return json({}, 404)
  }
  return { calls, fetchImpl }
}

test('reply back posts the comment and assigns the issue to the previous assignee', async () => {
  const { calls, fetchImpl } = replyBackGitHub()
  await withApiServer({ tokenProvider: async () => 't', fetchImpl }, async (base) => {
    const target = await fetch(`${base}/api/repos/o/r/issues/3/reply-back`)
    assert.deepEqual(await target.json(), { assignee: 'alice' })
    const response = await fetch(`${base}/api/repos/o/r/issues/3/reply-back`, {
      method: 'POST',
      headers: jsonHeaders,
      body: JSON.stringify({ body: 'hi' }),
    })
    assert.equal(response.status, 201)
    const result = await response.json()
    assert.equal(result.assigned, true)
    assert.equal(result.assignee, 'alice')
    assert.equal(result.comment.id, 9)
    assert.ok(calls.includes('PATCH /repos/o/r/issues/3'))
    assert.ok(calls.includes('{"assignees":["alice"]}'))
  })
})

test('reply back can carry the drawing as an image', async () => {
  const store = fakeCommentStore()
  const replyBack = replyBackGitHub()
  const fetchImpl = (url, options) =>
    new URL(url).pathname.endsWith('/comments') ? store.fetchImpl(url, options) : replyBack.fetchImpl(url, options)
  await withApiServer({ tokenProvider: async () => 't', ...store, fetchImpl }, async (base) => {
    const response = await fetch(`${base}/api/repos/o/r/issues/3/reply-back`, {
      method: 'POST',
      headers: jsonHeaders,
      body: JSON.stringify({
        requestId: 'request-0002',
        attachments: [{ contentType: 'image/png', data: pngBase64, alt: 'Drawing' }],
      }),
    })
    assert.equal(response.status, 201)
    assert.equal((await response.json()).assignee, 'alice')
    assert.equal(store.comments.length, 1)
  })
})

test('replaying a reply back with an image does not assign the issue again', async () => {
  const store = fakeCommentStore()
  // Assigned to bob, then to alice, then to me: the previous assignee is alice
  const timeline = [
    { event: 'assigned', assignee: { login: 'bob' } },
    { event: 'unassigned', assignee: { login: 'bob' } },
    { event: 'assigned', assignee: { login: 'alice' } },
    { event: 'unassigned', assignee: { login: 'alice' } },
    { event: 'assigned', assignee: { login: 'me' } },
  ]
  const replyBack = replyBackGitHub({ timeline })
  const fetchImpl = (url, options) =>
    new URL(url).pathname.endsWith('/comments') ? store.fetchImpl(url, options) : replyBack.fetchImpl(url, options)
  await withApiServer({ tokenProvider: async () => 't', ...store, fetchImpl }, async (base) => {
    const send = () =>
      fetch(`${base}/api/repos/o/r/issues/3/reply-back`, {
        method: 'POST',
        headers: jsonHeaders,
        body: JSON.stringify({
          requestId: 'request-0003',
          attachments: [{ contentType: 'image/png', data: pngBase64, alt: 'Drawing' }],
        }),
      })
    assert.equal((await send()).status, 201)
    const patches = () => replyBack.calls.filter((call) => call === 'PATCH /repos/o/r/issues/3').length
    assert.equal(patches(), 1)
    const retry = await send()
    assert.equal(retry.status, 200)
    assert.equal(patches(), 1)
    assert.equal(store.comments.length, 1)
  })
})

test('retrying a reply back whose comment could not be confirmed still assigns the issue', async () => {
  const store = fakeCommentStore()
  const replyBack = replyBackGitHub()
  let failed = false
  const fetchImpl = (url, options) => {
    if (!new URL(url).pathname.endsWith('/comments')) return replyBack.fetchImpl(url, options)
    // The first lookup after the upload, which confirms it, fails once
    if (options.method === 'GET' && store.comments.length > 0 && !failed) {
      failed = true
      throw new Error('network down')
    }
    return store.fetchImpl(url, options)
  }
  await withApiServer({ tokenProvider: async () => 't', ...store, fetchImpl }, async (base) => {
    const send = () =>
      fetch(`${base}/api/repos/o/r/issues/3/reply-back`, {
        method: 'POST',
        headers: jsonHeaders,
        body: JSON.stringify({
          requestId: 'request-0004',
          attachments: [{ contentType: 'image/png', data: pngBase64, alt: 'Drawing' }],
        }),
      })
    const patches = () => replyBack.calls.filter((call) => call === 'PATCH /repos/o/r/issues/3').length
    assert.equal((await send()).status, 502)
    assert.equal(store.comments.length, 1)
    assert.equal(patches(), 0)
    const retry = await send()
    assert.equal(retry.status, 201)
    assert.equal((await retry.json()).assignee, 'alice')
    assert.equal(patches(), 1)
    assert.equal((await send()).status, 200)
    assert.equal(patches(), 1)
    assert.equal(store.comments.length, 1)
  })
})

test('reply back still reports the comment when reassigning fails', async () => {
  const { fetchImpl } = replyBackGitHub({ assignFails: true })
  await withApiServer({ tokenProvider: async () => 't', fetchImpl }, async (base) => {
    const response = await fetch(`${base}/api/repos/o/r/issues/3/reply-back`, {
      method: 'POST',
      headers: jsonHeaders,
      body: JSON.stringify({ body: 'hi' }),
    })
    assert.equal(response.status, 201)
    const result = await response.json()
    assert.equal(result.assigned, false)
    assert.equal(result.comment.id, 9)
  })
})

test('reply back reports not assigned when GitHub silently ignores the assignment', async () => {
  const { fetchImpl } = replyBackGitHub({ assignFails: 'ignored' })
  await withApiServer({ tokenProvider: async () => 't', fetchImpl }, async (base) => {
    const response = await fetch(`${base}/api/repos/o/r/issues/3/reply-back`, {
      method: 'POST',
      headers: jsonHeaders,
      body: JSON.stringify({ body: 'hi' }),
    })
    assert.equal(response.status, 201)
    const result = await response.json()
    assert.equal(result.assigned, false)
    assert.equal(result.assignee, 'alice')
  })
})

test('reply back is unavailable without a previous assignee and posts nothing', async () => {
  const { calls, fetchImpl } = replyBackGitHub({
    timeline: [{ event: 'assigned', assignee: { login: 'me' } }],
  })
  await withApiServer({ tokenProvider: async () => 't', fetchImpl }, async (base) => {
    const target = await fetch(`${base}/api/repos/o/r/issues/3/reply-back`)
    assert.deepEqual(await target.json(), { assignee: null })
    const response = await fetch(`${base}/api/repos/o/r/issues/3/reply-back`, {
      method: 'POST',
      headers: jsonHeaders,
      body: JSON.stringify({ body: 'hi' }),
    })
    assert.equal(response.status, 409)
    assert.ok(!calls.includes('POST /repos/o/r/issues/3/comments'))
  })
})

test('reply back is not available in demo mode', async () => {
  await withServer({ demo: true }, async (base) => {
    const response = await fetch(`${base}/api/repos/o/r/issues/3/reply-back`)
    assert.equal(response.status, 501)
  })
})
