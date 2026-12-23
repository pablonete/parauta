import { listRecentIssues, resolveDemoNotebookRequest } from '../server/demo-data.js'

// Cloudflare Worker for the public sample instance. It always runs in demo
// mode: synthetic data only, no GitHub token. Static files come from the
// `dist` assets binding; only `/api/*` requests reach this code.
function json(status, body) {
  return Response.json(body, { status })
}

export default {
  async fetch(request) {
    const { pathname } = new URL(request.url)

    if (pathname === '/api/health') return json(200, { status: 'ok' })
    if (pathname === '/api/mode') return json(200, { demo: true })
    if (pathname === '/api/auth/status') return json(200, { authenticated: true })

    if (pathname === '/api/recent-issues') {
      if (request.method !== 'GET') return new Response(null, { status: 405 })
      return json(200, listRecentIssues())
    }

    if (pathname === '/api/notebooks' || pathname.startsWith('/api/notebooks/')) {
      if (request.method !== 'GET') return new Response(null, { status: 405 })
      let segments
      try {
        segments = pathname.split('/').slice(3).filter(Boolean).map(decodeURIComponent)
      } catch {
        return json(400, { error: 'Malformed URL' })
      }
      const result = resolveDemoNotebookRequest(segments)
      return json(result.status, result.body)
    }

    if (pathname.startsWith('/api/repos/')) {
      return json(501, { error: 'GitHub endpoints are not available in demo mode.' })
    }

    return json(404, { error: 'Not found' })
  },
}
