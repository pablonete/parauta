const API_BASE = 'https://api.github.com'
const REQUEST_TIMEOUT_MS = 15_000
const MAX_PAGES = 10

function nextPagePath(response) {
  const link = response.headers?.get?.('link') ?? ''
  const match = /<([^>]+)>;\s*rel="next"/.exec(link)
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

// Thin GitHub REST client. The token is used only in the Authorization header
// and never appears in results or error messages.
export function createGitHubClient({ tokenProvider, fetchImpl = fetch }) {
  async function request(method, path, body) {
    const token = await tokenProvider()
    let response
    try {
      response = await fetchImpl(`${API_BASE}${path}`, {
      method,
      headers: {
        accept: 'application/vnd.github+json',
        authorization: `Bearer ${token}`,
        'x-github-api-version': '2022-11-28',
        'user-agent': 'parauta',
        ...(body ? { 'content-type': 'application/json' } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      })
    } catch {
      throw new GitHubApiError(502, 'GitHub API is unreachable')
    }
    if (!response.ok) {
      throw new GitHubApiError(
        response.status,
        `GitHub API request failed with status ${response.status}`,
      )
    }
    let data
    try {
      data = await response.json()
    } catch {
      data = null
    }
    if (data === null || typeof data !== 'object') {
      throw new GitHubApiError(502, 'GitHub API returned an invalid response')
    }
    return { data, next: nextPagePath(response) }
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
      const repositories = await requestAll('/user/repos?per_page=100&sort=updated')
      return repositories.map((repository) => ({
        id: repository.full_name,
        name: repository.full_name,
        description: repository.description ?? '',
        issueCount: repository.open_issues_count ?? 0,
        url: repository.html_url,
      }))
    },
    async listIssues(owner, repo, { state = 'open' } = {}) {
      const issues = await requestAll(
        `${repoPath(owner, repo)}/issues?state=${encodeURIComponent(state)}&per_page=100`,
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
        `${repoPath(owner, repo)}/issues/${number}/comments?per_page=100`,
      )
      return comments.map(toComment)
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

function toIssue(issue) {
  return {
    number: issue.number,
    title: issue.title,
    body: issue.body ?? '',
    state: issue.state,
    author: issue.user?.login ?? null,
    commentCount: issue.comments,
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
