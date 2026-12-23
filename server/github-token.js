import { execFile } from 'node:child_process'

export class GitHubTokenError extends Error {
  constructor(message) {
    super(message)
    this.name = 'GitHubTokenError'
  }
}

// Uses GH_TOKEN or GITHUB_TOKEN when set (for example in a container without
// the gh CLI), otherwise runs `gh auth token` on the server. The token is
// returned to the caller only; error messages never include the command output.
export function createTokenProvider({ run = execFile, env = process.env } = {}) {
  return function getGitHubToken() {
    return new Promise((resolve, reject) => {
      const fromEnv = (env.GH_TOKEN || env.GITHUB_TOKEN || '').trim()
      if (fromEnv) {
        resolve(fromEnv)
        return
      }
      run('gh', ['auth', 'token'], { timeout: 10_000 }, (error, stdout) => {
        const token = typeof stdout === 'string' ? stdout.trim() : ''
        if (error || !token) {
          reject(
            new GitHubTokenError(
              'No GitHub token available. Set GH_TOKEN or run `gh auth login` on the server.',
            ),
          )
          return
        }
        resolve(token)
      })
    })
  }
}

export const getGitHubToken = createTokenProvider()
