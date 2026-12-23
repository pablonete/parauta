import { execFile } from 'node:child_process'

export class GitHubTokenError extends Error {
  constructor(message) {
    super(message)
    this.name = 'GitHubTokenError'
  }
}

// Runs `gh auth token` on the server. The token is returned to the caller
// only; error messages never include the command output.
export function createTokenProvider({ run = execFile } = {}) {
  return function getGitHubToken() {
    return new Promise((resolve, reject) => {
      run('gh', ['auth', 'token'], { timeout: 10_000 }, (error, stdout) => {
        const token = typeof stdout === 'string' ? stdout.trim() : ''
        if (error || !token) {
          reject(
            new GitHubTokenError(
              'No GitHub token available. Run `gh auth login` on the server.',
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
