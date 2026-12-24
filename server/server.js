import { timingSafeEqual } from 'node:crypto'
import http from 'node:http'
import path from 'node:path'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'

import {
  AttachmentError,
  createAttachmentPoster,
  isValidRequestId,
  MAX_ATTACHMENTS_REQUEST_BYTES,
  parseAttachments,
} from './attachments.js'
import { listRecentIssues, resolveDemoNotebookRequest } from './demo-data.js'
import {
  createGitHubClient,
  GitHubApiError,
  GitHubRateLimitError,
} from './github-client.js'
import { getGitHubToken, GitHubTokenError } from './github-token.js'

const directory = path.dirname(fileURLToPath(import.meta.url))
const distDirectory = path.resolve(directory, '../dist')

function sendJson(response, status, body) {
  response.writeHead(status, { 'content-type': 'application/json' })
  response.end(JSON.stringify(body))
}

class RequestError extends Error {
  constructor(status, message) {
    super(message)
    this.status = status
  }
}

async function readJsonBody(request, limit = 1_000_000) {
  const chunks = []
  let size = 0
  for await (const chunk of request) {
    size += chunk.length
    if (size <= limit) chunks.push(chunk)
  }
  // The body is drained first so the client receives the response cleanly.
  if (size > limit) throw new RequestError(413, 'Request body too large')
  let parsed
  try {
    parsed = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')
  } catch {
    throw new RequestError(400, 'Invalid JSON body')
  }
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new RequestError(400, 'Body must be a JSON object')
  }
  return parsed
}

const defaultAllowedHosts = ['localhost', '127.0.0.1', '[::1]']

// PARAUTA_ALLOWED_HOSTS is a comma-separated list of hostnames (any port) or
// host:port pairs (exact match). Empty entries are ignored.
function parseAllowedHosts(value) {
  const hosts = (value ?? '')
    .split(',')
    .map((host) => host.trim().toLowerCase())
    .filter(Boolean)
  return hosts.length > 0 ? hosts : defaultAllowedHosts
}

function isHostAllowed(host, allowedHosts) {
  const normalized = host.toLowerCase()
  return (
    allowedHosts.includes(normalized) ||
    allowedHosts.includes(normalized.replace(/:\d+$/, ''))
  )
}

// Blocks DNS rebinding (unexpected Host) and cross-site writes (foreign
// Origin, non-JSON content type that skips CORS preflight).
function checkApiRequest(request, allowedHosts) {
  const host = request.headers.host ?? ''
  if (!isHostAllowed(host, allowedHosts)) {
    return { status: 403, error: 'Host not allowed' }
  }
  if (request.method === 'POST') {
    const origin = request.headers.origin
    if (origin !== undefined) {
      let originHost = null
      try {
        originHost = new URL(origin).host
      } catch {
        // Treated as foreign below.
      }
      if (originHost?.toLowerCase() !== host.toLowerCase()) {
        return { status: 403, error: 'Cross-origin requests are not allowed' }
      }
    }
    const contentType = (request.headers['content-type'] ?? '')
      .split(';')[0]
      .trim()
      .toLowerCase()
    if (contentType !== 'application/json') {
      return { status: 415, error: 'Content-Type must be application/json' }
    }
  }
  return null
}

// A self-hosted instance acts with the owner's GitHub token, so non-demo
// requests to token-backed endpoints must carry PARAUTA_ACCESS_TOKEN as a
// bearer token. Without a configured token the guard fails closed. Passing
// `false` disables it (tests only).
function checkAccess(request, accessToken) {
  if (accessToken === false) return null
  if (!accessToken) {
    return {
      status: 503,
      error: 'Access token not configured. Set PARAUTA_ACCESS_TOKEN.',
    }
  }
  const match = /^Bearer (.+)$/.exec(request.headers.authorization ?? '')
  const given = Buffer.from(match?.[1] ?? '')
  const expected = Buffer.from(accessToken)
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) {
    return { status: 401, error: 'Access token required' }
  }
  return null
}

const githubAuthMessage =
  'GitHub rejected the server\'s token. Run "gh auth login" on the server or renew its token.'

function sendGitHubError(response, error) {
  if (error instanceof RequestError || error instanceof AttachmentError) {
    sendJson(response, error.status, { error: error.message })
  } else if (error instanceof GitHubRateLimitError) {
    response.setHeader('retry-after', String(error.retryAfterSeconds))
    sendJson(response, 429, { error: error.message })
  } else if (error instanceof GitHubApiError && error.status === 401) {
    // Distinct from 401 "Access token required", which is about the Parauta token.
    sendJson(response, 502, { error: githubAuthMessage, code: 'github_auth' })
  } else if (error instanceof GitHubApiError) {
    const status = error.status === 404 ? 404 : 502
    sendJson(response, status, { error: error.message })
  } else if (error instanceof GitHubTokenError) {
    sendJson(response, 502, { error: error.message, code: 'github_auth' })
  } else {
    console.error(`Unhandled error: ${error?.name}`)
    sendJson(response, 500, { error: 'Internal error' })
  }
}

async function respondWithGitHub(response, load) {
  try {
    sendJson(response, 200, await load())
  } catch (error) {
    sendGitHubError(response, error)
  }
}

const repoRoute =
  /^\/api\/repos\/([\w.-]+)\/([\w.-]+)\/issues(?:\/(\d+)(\/comments(\/images)?|\/reply-back)?)?$/

async function handleGitHubApi(request, response, github, url, postWithAttachments) {
  const match = repoRoute.exec(url.pathname)
  if (!match) return false
  const [, owner, repo, number, segment, images] = match
  const replyBack = segment === '/reply-back'
  const comments = replyBack ? undefined : segment

  try {
    const method = request.method
    if (!number && method === 'GET') {
      const state = url.searchParams.get('state') ?? 'open'
      if (!['open', 'closed', 'all'].includes(state)) {
        sendJson(response, 400, { error: 'Invalid state' })
        return true
      }
      sendJson(response, 200, await github.listIssues(owner, repo, { state }))
    } else if (!number && method === 'POST') {
      const { title, body } = await readJsonBody(request)
      if (typeof title !== 'string' || !title.trim()) {
        sendJson(response, 400, { error: 'title is required' })
        return true
      }
      sendJson(
        response,
        201,
        await github.createIssue(owner, repo, {
          title,
          body: typeof body === 'string' ? body : undefined,
        }),
      )
    } else if (number && replyBack && method === 'GET') {
      sendJson(response, 200, {
        assignee: await github.findReplyBackAssignee(owner, repo, number),
      })
    } else if (number && replyBack && method === 'POST') {
      const { body, attachments, requestId } = await readJsonBody(
        request,
        MAX_ATTACHMENTS_REQUEST_BYTES,
      )
      const withImages = attachments !== undefined
      if (withImages ? body !== undefined && typeof body !== 'string' : typeof body !== 'string' || !body.trim()) {
        sendJson(response, 400, { error: withImages ? 'body must be a string' : 'body is required' })
        return true
      }
      if (withImages && !isValidRequestId(requestId)) {
        sendJson(response, 400, { error: 'requestId is required' })
        return true
      }
      if (!withImages && body.length > 1_000_000) {
        sendJson(response, 413, { error: 'Request body too large' })
        return true
      }
      const parsedAttachments = withImages ? parseAttachments(attachments) : null
      const target = { owner, repo, number }
      // A replay of a posted request must not touch the assignee: after the
      // first attempt assigned it, the "previous assignee" is someone else.
      const replay = parsedAttachments ? await postWithAttachments.find({ ...target, requestId }) : null
      let assignee = replay ? null : await github.findReplyBackAssignee(owner, repo, number)
      if (!replay && !assignee) {
        sendJson(response, 409, { error: 'There is no previous assignee to reply back to.' })
        return true
      }
      let comment
      if (parsedAttachments) {
        const result = await postWithAttachments({
          ...target,
          body: (body ?? '').trim(),
          attachments: parsedAttachments,
          requestId,
        })
        comment = result.comment
        if (replay) {
          // The comment may exist without the assignment (the first attempt
          // failed after posting), but if the issue is no longer assigned to
          // this user the first attempt already handed it back: leave it alone.
          assignee = await github.findReplyBackAssignee(owner, repo, number, { onlyIfAssignedToViewer: true })
          if (!assignee) {
            sendJson(response, 200, { comment, duplicate: true })
            return true
          }
        }
      } else {
        comment = await github.createComment(owner, repo, number, body)
      }
      let assigned = true
      try {
        await github.assignIssue(owner, repo, number, assignee)
      } catch {
        assigned = false
      }
      sendJson(response, 201, { comment, assignee, assigned })
    } else if (number && !comments && method === 'GET') {
      sendJson(response, 200, await github.getIssue(owner, repo, number))
    } else if (number && images && method === 'POST') {
      const { body, attachments, requestId } = await readJsonBody(
        request,
        MAX_ATTACHMENTS_REQUEST_BYTES,
      )
      if (!isValidRequestId(requestId)) {
        sendJson(response, 400, { error: 'requestId is required' })
        return true
      }
      if (body !== undefined && typeof body !== 'string') {
        sendJson(response, 400, { error: 'body must be a string' })
        return true
      }
      const result = await postWithAttachments({
        owner,
        repo,
        number,
        body: (body ?? '').trim(),
        attachments: parseAttachments(attachments),
        requestId,
      })
      sendJson(response, result.duplicate ? 200 : 201, result.comment)
    } else if (number && comments && !images && method === 'GET') {
      sendJson(response, 200, await github.listComments(owner, repo, number))
    } else if (number && comments && !images && method === 'POST') {
      const { body } = await readJsonBody(request)
      if (typeof body !== 'string' || !body.trim()) {
        sendJson(response, 400, { error: 'body is required' })
        return true
      }
      sendJson(
        response,
        201,
        await github.createComment(owner, repo, number, body),
      )
    } else {
      response.writeHead(405)
      response.end()
    }
  } catch (error) {
    sendGitHubError(response, error)
  }
  return true
}

// Demo mode serves synthetic data and never asks for a GitHub token.
export function createServer({
  tokenProvider = getGitHubToken,
  fetchImpl = fetch,
  runGh,
  demo = process.env.PARAUTA_DEMO === '1',
  allowedHosts = parseAllowedHosts(process.env.PARAUTA_ALLOWED_HOSTS),
  accessToken = process.env.PARAUTA_ACCESS_TOKEN,
} = {}) {
  const github = createGitHubClient({ tokenProvider, fetchImpl })
  const postWithAttachments = createAttachmentPoster({ github, tokenProvider, runGh })
  return http.createServer(async (request, response) => {
    let url
    try {
      url = new URL(request.url, 'http://localhost')
    } catch {
      sendJson(response, 400, { error: 'Invalid URL' })
      return
    }

    if (request.url === '/api/mode') {
      sendJson(response, 200, { demo })
      return
    }

    if (request.url === '/api/auth/status' && demo) {
      sendJson(response, 200, { authenticated: true })
      return
    }

    if (url.pathname.startsWith('/api/repos/')) {
      if (demo) {
        sendJson(response, 501, { error: 'GitHub endpoints are not available in demo mode.' })
        return
      }
      const rejection = checkApiRequest(request, allowedHosts)
      if (rejection) {
        sendJson(response, rejection.status, { error: rejection.error })
        return
      }
      const denied = checkAccess(request, accessToken)
      if (denied) {
        sendJson(response, denied.status, { error: denied.error })
        return
      }
      if (await handleGitHubApi(request, response, github, url, postWithAttachments)) return
    }

    const pathname = request.url.split('?')[0]
    if (pathname === '/api/recent-issues' && request.method === 'GET') {
      if (demo) {
        sendJson(response, 200, listRecentIssues())
        return
      }
      const rejection = checkApiRequest(request, allowedHosts)
      if (rejection) {
        sendJson(response, rejection.status, { error: rejection.error })
        return
      }
      const denied = checkAccess(request, accessToken)
      if (denied) {
        sendJson(response, denied.status, { error: denied.error })
        return
      }
      await respondWithGitHub(response, async () => github.listRecentIssues())
      return
    }
    if (
      request.method === 'GET' &&
      (pathname === '/api/notebooks' || pathname.startsWith('/api/notebooks/'))
    ) {
      if (!demo) {
        const notebookPath = /^\/api\/notebooks\/([\w.-]+)\/([\w.-]+)(\/issues(?:\/(\d+)\/comments)?)?$/.exec(pathname)
        if (notebookPath?.slice(1, 3).some((part) => /^\.+$/.test(part))) {
          sendJson(response, 400, { error: 'Invalid repository' })
          return
        }
        if (pathname !== '/api/notebooks' && !notebookPath) {
          sendJson(response, 501, { error: 'Only the notebook list, notebook lookup, notebook issues, and issue comments are available outside demo mode for now.' })
          return
        }
        const rejection = checkApiRequest(request, allowedHosts)
        if (rejection) {
          sendJson(response, rejection.status, { error: rejection.error })
          return
        }
        const denied = checkAccess(request, accessToken)
        if (denied) {
          sendJson(response, denied.status, { error: denied.error })
          return
        }
        await respondWithGitHub(response, async () => {
          if (!notebookPath) return github.listRepositories()
          if (notebookPath[4]) {
            return github.listComments(notebookPath[1], notebookPath[2], notebookPath[4])
          }
          if (notebookPath[3] === '/issues') {
            return github.listIssues(notebookPath[1], notebookPath[2])
          }
          return github.getRepository(notebookPath[1], notebookPath[2])
        })
        return
      }
      let segments
      try {
        segments = pathname.split('/').slice(3).filter(Boolean).map(decodeURIComponent)
      } catch {
        sendJson(response, 400, { error: 'Malformed URL' })
        return
      }
      const result = resolveDemoNotebookRequest(segments)
      sendJson(response, result.status, result.body)
      return
    }

    if (request.url === '/api/auth/status') {
      const denied = checkAccess(request, accessToken)
      if (denied) {
        sendJson(response, denied.status, { error: denied.error })
        return
      }
      let authenticated = true
      try {
        await tokenProvider()
      } catch {
        authenticated = false
      }
      response.writeHead(200, { 'content-type': 'application/json' })
      response.end(JSON.stringify({ authenticated }))
      return
    }

    if (request.url === '/api/health') {
      response.writeHead(200, { 'content-type': 'application/json' })
      response.end(JSON.stringify({ status: 'ok' }))
      return
    }

    if (request.method !== 'GET') {
      response.writeHead(405)
      response.end()
      return
    }

    try {
      const requestedPath = request.url === '/' ? 'index.html' : request.url.slice(1)
      const filePath = path.resolve(distDirectory, requestedPath)
      if (
        filePath !== distDirectory &&
        !filePath.startsWith(`${distDirectory}${path.sep}`)
      ) {
        response.writeHead(404)
        response.end('Not found')
        return
      }
      const file = await readFile(filePath)
      const contentTypes = {
        '.html': 'text/html; charset=utf-8',
        '.js': 'text/javascript; charset=utf-8',
        '.css': 'text/css; charset=utf-8',
        '.svg': 'image/svg+xml',
      }
      const extension = path.extname(requestedPath)
      response.writeHead(200, {
        'content-type': contentTypes[extension] ?? 'application/octet-stream',
      })
      response.end(file)
    } catch {
      response.writeHead(404)
      response.end('Not found')
    }
  })
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT ?? 4173)
  if (process.env.PARAUTA_DEMO !== '1' && !process.env.PARAUTA_ACCESS_TOKEN) {
    console.warn('PARAUTA_ACCESS_TOKEN is not set: token-backed endpoints are disabled.')
  }
  const host = process.env.HOST || '127.0.0.1'
  const server = createServer().listen(port, host, () => {
    console.log(`Parauta server listening on http://${host}:${port}`)
  })
  // As PID 1 in a container the default signal handling does nothing.
  for (const signal of ['SIGTERM', 'SIGINT']) {
    process.on(signal, () => server.close(() => process.exit(0)))
  }
}
