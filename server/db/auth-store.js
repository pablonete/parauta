import { randomBytes } from 'node:crypto'

import { sha256Hex } from './crypto.js'

export const LOGIN_STATE_TTL_MS = 10 * 60 * 1000

// Unscoped access for the sign-in routes and the auth middleware only (an
// import-scan test enforces it). Prefer `createUserStore` everywhere else.
// Secrets (login state, session ids) are stored as SHA-256 hashes.
export function createAuthStore(db, { now = Date.now } = {}) {
  const statements = {
    insertState: db.prepare(
      'INSERT INTO oauth_states (state_hash, verifier, expires_at) VALUES (?, ?, ?)',
    ),
    // Single use: the row is claimed atomically, and only while still valid.
    claimState: db.prepare(
      `UPDATE oauth_states SET used_at = ?
       WHERE state_hash = ? AND used_at IS NULL AND expires_at > ?
       RETURNING verifier`,
    ),
    purgeStates: db.prepare('DELETE FROM oauth_states WHERE expires_at <= ? OR used_at IS NOT NULL'),
    upsertUser: db.prepare(
      `INSERT INTO users (github_id, login, created_at) VALUES (?, ?, ?)
       ON CONFLICT (github_id) DO UPDATE SET login = excluded.login
       RETURNING id, github_id, login`,
    ),
    insertSession: db.prepare(
      'INSERT INTO sessions (id_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)',
    ),
    resolveSession: db.prepare(
      `SELECT users.id, users.github_id, users.login
       FROM sessions JOIN users ON users.id = sessions.user_id
       WHERE sessions.id_hash = ? AND sessions.revoked_at IS NULL AND sessions.expires_at > ?`,
    ),
    revokeSession: db.prepare(
      'UPDATE sessions SET revoked_at = ? WHERE id_hash = ? AND revoked_at IS NULL',
    ),
    deleteUser: db.prepare('DELETE FROM users WHERE id = ?'),
  }

  const toUser = (row) => (row ? { id: row.id, githubId: row.github_id, login: row.login } : null)

  return {
    createLoginState({ state, verifier }) {
      const at = now()
      statements.purgeStates.run(at)
      statements.insertState.run(sha256Hex(state), verifier, at + LOGIN_STATE_TTL_MS)
    },
    // Returns the PKCE verifier once, then null (also when expired or unknown).
    consumeLoginState(state) {
      const at = now()
      return statements.claimState.get(at, sha256Hex(state), at)?.verifier ?? null
    },
    upsertUserByGithubId({ githubId, login }) {
      return toUser(statements.upsertUser.get(githubId, login, now()))
    },
    // Always creates a fresh id (no fixation). The raw id is returned once for
    // the cookie; only its hash is stored.
    createSession({ userId, expiresAt }) {
      const sessionId = randomBytes(32).toString('base64url')
      statements.insertSession.run(sha256Hex(sessionId), userId, now(), expiresAt)
      return { sessionId, expiresAt }
    },
    // The one user the session belongs to, or null if unknown, expired or revoked.
    resolveSession: (idHash) => toUser(statements.resolveSession.get(idHash, now())),
    revokeSession: (idHash) => statements.revokeSession.run(now(), idHash).changes > 0,
    deleteUser: (userId) => statements.deleteUser.run(userId).changes > 0,
  }
}
