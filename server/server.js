import http from 'node:http'
import path from 'node:path'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'

import { getGitHubToken } from './github-token.js'

const directory = path.dirname(fileURLToPath(import.meta.url))
const distDirectory = path.resolve(directory, '../dist')

export function createServer({ tokenProvider = getGitHubToken } = {}) {
  return http.createServer(async (request, response) => {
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
