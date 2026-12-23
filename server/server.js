import http from 'node:http'
import path from 'node:path'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'

import { findNotebook, listNotebooks } from './demo-data.js'
import { getGitHubToken } from './github-token.js'

const directory = path.dirname(fileURLToPath(import.meta.url))
const distDirectory = path.resolve(directory, '../dist')

function sendJson(response, status, body) {
  response.writeHead(status, { 'content-type': 'application/json' })
  response.end(JSON.stringify(body))
}

// Demo mode serves synthetic data and never asks for a GitHub token.
export function createServer({
  tokenProvider = getGitHubToken,
  demo = process.env.PARAUTA_DEMO === '1',
} = {}) {
  return http.createServer(async (request, response) => {
    if (request.url === '/api/mode') {
      sendJson(response, 200, { demo })
      return
    }

    if (request.url === '/api/auth/status' && demo) {
      sendJson(response, 200, { authenticated: true })
      return
    }

    const pathname = request.url.split('?')[0]
    if (
      request.method === 'GET' &&
      (pathname === '/api/notebooks' || pathname.startsWith('/api/notebooks/'))
    ) {
      if (!demo) {
        sendJson(response, 501, { error: 'Notebooks are only available in demo mode for now.' })
        return
      }
      let segments
      try {
        segments = pathname.split('/').slice(3).filter(Boolean).map(decodeURIComponent)
      } catch {
        sendJson(response, 400, { error: 'Malformed URL' })
        return
      }
      if (segments.length === 0) {
        sendJson(response, 200, listNotebooks())
        return
      }
      const notebook = findNotebook(`${segments[0]}/${segments[1]}`)
      if (!notebook) {
        sendJson(response, 404, { error: 'Notebook not found' })
        return
      }
      const rest = segments.slice(2)
      if (rest.length === 0) {
        sendJson(response, 200, { ...notebook, issues: notebook.issues.map(({ comments: _comments, ...issue }) => issue) })
        return
      }
      if (rest[0] === 'issues' && rest.length === 2) {
        const issue = notebook.issues.find((item) => String(item.number) === rest[1])
        if (issue) {
          sendJson(response, 200, issue)
          return
        }
      }
      sendJson(response, 404, { error: 'Not found' })
      return
    }

    if (request.url === '/api/auth/status') {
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
  createServer().listen(port, '127.0.0.1', () => {
    console.log(`Parauta server listening on http://127.0.0.1:${port}`)
  })
}
