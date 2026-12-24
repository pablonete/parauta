import { createHash } from 'node:crypto'

const API_BASE = 'https://api.github.com'
const REQUEST_TIMEOUT_MS = 15_000
const MAX_PAGES = 10
const PAGE_SIZE = 100
const MAX_CACHE_ENTRIES = 500
const MAX_RETRY_AFTER_S = 3600

function linkPath(response, rel) {
  const link = response.headers?.get?.('link') ?? ''
  const match = new RegExp(`<([^>]+)>;\\s*rel="${rel}"`).exec(link)
  if (!match) return null
  const url = new URL(match[1])
  return url.origin === API_BASE ? `${url.pathname}${url.search}` : null
}

export class GitHubApiError extends Error {
  constructor(status, message) {
    super(message)
    this.name = 'GitHubApiError'
    this.status = status
  }
}

export class GitHubRateLimitError extends GitHubApiError {
  constructor(retryAfterSeconds) {
    super(429, 'GitHub API rate limit exceeded')
    this.name = 'GitHubRateLimitError'
    this.retryAfterSeconds = retryAfterSeconds
  }
}

// Returns the wait in seconds when the response signals a rate limit.
function rateLimitWait(response, now) {
  if (![403, 429].includes(response.status)) return null
  const headers = response.headers
  const retryAfter = Number(headers?.get?.('retry-after'))
  if (Number.isFinite(retryAfter) && retryAfter > 0) {
    return Math.min(Math.ceil(retryAfter), MAX_RETRY_AFTER_S)
  }
  const exhausted = headers?.get?.('x-ratelimit-remaining') === '0'
  if (!exhausted && response.status === 403) return null
  const reset = Number(headers?.get?.('x-ratelimit-reset'))
  const wait = Number.isFinite(reset) && reset > 0 ? reset - now() / 1000 : 60
  return Math.min(Math.max(Math.ceil(wait), 1), MAX_RETRY_AFTER_S)
}

// Thin GitHub REST client. The token is used only in the Authorization header
// and never appears in results or error messages.
export function createGitHubClient({
  tokenProvider,
  fetchImpl = fetch,
  now = Date.now,
}) {
  // Conditional GETs: a 304 answer doesn't count against the rate limit.
  const cache = new Map()
  // Rate limits belong to a token (one user), so one user's limit never
  // blocks another's requests.
  const blockedUntilByToken = new Map()

  function remember(key, entry) {
    cache.delete(key)
    cache.set(key, entry)
    if (cache.size > MAX_CACHE_ENTRIES) cache.delete(cache.keys().next().value)
  }

  // `fresh` skips the ETag cache entirely: no conditional request, no cached
  // fallback when rate limited, and the answer isn't stored.
  async function request(method, path, body, { allowEmpty = false, fresh = false } = {}) {
    const token = await tokenProvider()
    const tokenHash = createHash('sha256').update(token).digest('hex')
    const cacheKey = method === 'GET' && !fresh ? `${tokenHash} ${path}` : null
    for (const [hash, until] of blockedUntilByToken) {
      if (until <= now()) blockedUntilByToken.delete(hash)
    }
    const blockedUntil = blockedUntilByToken.get(tokenHash) ?? 0
    const cached = cacheKey ? cache.get(cacheKey) : undefined
    if (now() < blockedUntil) {
      if (cached) return { data: cached.data, next: cached.next, last: cached.last }
      throw new GitHubRateLimitError(Math.ceil((blockedUntil - now()) / 1000))
    }
    let response
    try {
      response = await fetchImpl(`${API_BASE}${path}`, {
      method,
      headers: {
        accept: 'application/vnd.github+json',
        authorization: `Bearer ${token}`,
        'x-github-api-version': '2022-11-28',
        'user-agent': 'parauta',
        ...(cached ? { 'if-none-match': cached.etag } : {}),
        ...(body ? { 'content-type': 'application/json' } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      })
    } catch {
      throw new GitHubApiError(502, 'GitHub API is unreachable')
    }
    if (response.status === 304 && cached) {
      remember(cacheKey, cached)
      return { data: cached.data, next: cached.next, last: cached.last }
    }
    const wait = rateLimitWait(response, now)
    if (wait !== null) {
      blockedUntilByToken.set(tokenHash, now() + wait * 1000)
      if (cached) return { data: cached.data, next: cached.next, last: cached.last }
      throw new GitHubRateLimitError(wait)
    }
    if (!response.ok) {
      throw new GitHubApiError(
        response.status,
        `GitHub API request failed with status ${response.status}`,
      )
    }
    if (allowEmpty) return { data: null, next: null, last: null }
    let data
    try {
      data = await response.json()
    } catch {
      data = null
    }
    if (data === null || typeof data !== 'object') {
      throw new GitHubApiError(502, 'GitHub API returned an invalid response')
    }
    const next = linkPath(response, 'next')
    const last = linkPath(response, 'last')
    const etag = response.headers?.get?.('etag')
    // The ETag doesn't cover the Link header, so a full last page could hide
    // a page 2 created later.
    const fullLastPage =
      Array.isArray(data) && data.length >= PAGE_SIZE && !next
    if (cacheKey && etag && !fullLastPage) remember(cacheKey, { etag, data, next, last })
    return { data, next, last }
  }

  async function requestJson(method, path, body) {
    return (await request(method, path, body)).data
  }

  // Follows `Link: rel="next"` so long lists aren't silently truncated.
  async function requestAll(path) {
    const items = []
    let next = path
    for (let page = 0; next && page < MAX_PAGES; page += 1) {
      const result = await request('GET', next)
      if (!Array.isArray(result.data)) {
        throw new GitHubApiError(502, 'GitHub API returned an invalid response')
      }
      items.push(...result.data)
      next = result.next
    }
    return items
  }

  const repoPath = (owner, repo) =>
    `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`

  return {
    async listRepositories() {
      const repositories = await requestAll(
        `/user/repos?per_page=${PAGE_SIZE}&sort=updated&affiliation=owner,collaborator,organization_member`,
      )
      return repositories
        .filter((repository) => !repository.disabled && repository.has_issues !== false)
        .map(toRepository)
    },
    async getRepository(owner, repo) {
      const repository = await requestJson('GET', repoPath(owner, repo))
      if (repository.disabled || repository.has_issues === false) {
        throw new GitHubApiError(404, 'Repository has no issues')
      }
      return toRepository(repository)
    },
    // Open issues updated most recently across the repositories the token sees.
    async listRecentIssues(limit = 30) {
      const result = await request(
        'GET',
        `/issues?filter=all&state=open&sort=updated&direction=desc&pulls=false&per_page=${PAGE_SIZE}`,
      )
      if (!Array.isArray(result.data)) {
        throw new GitHubApiError(502, 'GitHub API returned an invalid response')
      }
      return result.data
        .filter((issue) => !issue.pull_request && issue.repository?.full_name)
        .slice(0, limit)
        .map((issue) => ({
          notebookId: issue.repository.full_name,
          notebookName: issue.repository.full_name,
          number: issue.number,
          title: issue.title,
          updatedAt: issue.updated_at,
        }))
    },
    async listIssues(owner, repo, { state = 'open' } = {}) {
      const issues = await requestAll(
        `${repoPath(owner, repo)}/issues?state=${encodeURIComponent(state)}&sort=updated&direction=desc&per_page=${PAGE_SIZE}`,
      )
      // The issues endpoint also returns pull requests.
      return issues.filter((issue) => !issue.pull_request).map(toIssue)
    },
    async getIssue(owner, repo, number) {
      const issue = await requestJson(
        'GET',
        `${repoPath(owner, repo)}/issues/${number}`,
      )
      if (issue.pull_request) throw new GitHubApiError(404, 'Not an issue')
      return toIssue(issue)
    },
    async createIssue(owner, repo, { title, body }) {
      return toIssue(
        await requestJson('POST', `${repoPath(owner, repo)}/issues`, {
          title,
          body,
        }),
      )
    },
    async listComments(owner, repo, number) {
      const comments = await requestAll(
        `${repoPath(owner, repo)}/issues/${number}/comments?per_page=${PAGE_SIZE}`,
      )
      return comments.map(toComment)
    },
    // Newest comments only (the last two pages), so lookups still work on
    // issues with more comments than listComments follows. Always fresh: a
    // stale list would hide a comment that was just posted.
    async listRecentComments(owner, repo, number) {
      const base = `${repoPath(owner, repo)}/issues/${number}/comments?per_page=100`
      const first = await request('GET', base, undefined, { fresh: true })
      if (!Array.isArray(first.data)) {
        throw new GitHubApiError(502, 'GitHub API returned an invalid response')
      }
      if (!first.last) return first.data.map(toComment)
      const lastPage = Number(new URL(`${API_BASE}${first.last}`).searchParams.get('page'))
      const pages = [lastPage]
      if (lastPage > 2) pages.unshift(lastPage - 1)
      const comments = lastPage > 2 ? [] : [...first.data]
      for (const page of pages) {
        const result = await request('GET', `${base}&page=${page}`, undefined, { fresh: true })
        if (!Array.isArray(result.data)) {
          throw new GitHubApiError(502, 'GitHub API returned an invalid response')
        }
        comments.push(...result.data)
      }
      return comments.map(toComment)
    },
    async deleteComment(owner, repo, id) {
      await request('DELETE', `${repoPath(owner, repo)}/issues/comments/${id}`, undefined, {
        allowEmpty: true,
      })
    },
    // The person the issue was assigned to before its current assignee, never
    // the token's own user. Null when there is none.
    async findReplyBackAssignee(owner, repo, number, { onlyIfAssignedToViewer = false } = {}) {
      const [viewer, issue, events] = await Promise.all([
        requestJson('GET', '/user'),
        requestJson('GET', `${repoPath(owner, repo)}/issues/${number}`),
        requestAll(`${repoPath(owner, repo)}/issues/${number}/timeline?per_page=${PAGE_SIZE}`),
      ])
      const current = new Set((issue.assignees ?? []).map((user) => user.login.toLowerCase()))
      const me = String(viewer.login ?? '').toLowerCase()
      if (onlyIfAssignedToViewer && !current.has(me)) return null
      for (const event of events.slice().reverse()) {
        const login = event?.assignee?.login
        if (!['assigned', 'unassigned'].includes(event?.event) || !login) continue
        if (current.has(login.toLowerCase()) || login.toLowerCase() === me) continue
        return login
      }
      return null
    },
    // GitHub answers 200 with the old assignees when the token can't assign,
    // so the result is checked.
    async assignIssue(owner, repo, number, login) {
      const issue = await requestJson('PATCH', `${repoPath(owner, repo)}/issues/${number}`, {
        assignees: [login],
      })
      const assigned = (issue.assignees ?? []).some(
        (user) => String(user.login).toLowerCase() === login.toLowerCase(),
      )
      if (!assigned) throw new GitHubApiError(403, 'The issue could not be assigned')
    },
    async createComment(owner, repo, number, body) {
      return toComment(
        await requestJson(
          'POST',
          `${repoPath(owner, repo)}/issues/${number}/comments`,
          { body },
        ),
      )
    },
  }
}

function toRepository(repository) {
  return {
    id: repository.full_name,
    name: repository.full_name,
    description: repository.description ?? null,
    issueCount: null,
    topics: Array.isArray(repository.topics) ? repository.topics : [],
  }
}

function toIssue(issue) {
  return {
    number: issue.number,
    title: issue.title,
    body: issue.body ?? '',
    state: issue.state,
    author: issue.user?.login ?? null,
    commentCount: issue.comments,
    labels: (issue.labels ?? [])
      .map((label) => (typeof label === 'string' ? { name: label, color: null } : label))
      .map((label) => ({ name: label.name, color: label.color ?? null })),
    assignee: issue.assignee
      ? { login: issue.assignee.login, avatarUrl: issue.assignee.avatar_url ?? null }
      : null,
    url: issue.html_url,
    createdAt: issue.created_at,
    updatedAt: issue.updated_at,
  }
}

function toComment(comment) {
  return {
    id: comment.id,
    body: comment.body ?? '',
    author: comment.user?.login ?? null,
    url: comment.html_url,
    createdAt: comment.created_at,
    updatedAt: comment.updated_at,
  }
}
