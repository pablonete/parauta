import { decrypt, encrypt, parseTokenKey } from './crypto.js'

// The only API for user-owned data. It is created per request from the
// session's user id, takes no user id argument, and every statement is
// filtered by that id. Add new methods here, never a query without `user_id`.
export function createUserStore(db, userId, { tokenKey, now = Date.now } = {}) {
  if (!Number.isInteger(userId)) throw new TypeError('userId must be an integer')
  const key = tokenKey ? parseTokenKey(tokenKey) : null
  const aad = `github-tokens:${userId}`
  const requireKey = () => {
    if (!key) throw new Error('A token key is required to store GitHub tokens')
    return key
  }

  const statements = {
    getSetting: db.prepare('SELECT value FROM user_settings WHERE user_id = ? AND key = ?'),
    setSetting: db.prepare(
      `INSERT INTO user_settings (user_id, key, value) VALUES (?, ?, ?)
       ON CONFLICT (user_id, key) DO UPDATE SET value = excluded.value`,
    ),
    deleteSetting: db.prepare('DELETE FROM user_settings WHERE user_id = ? AND key = ?'),
    listSettings: db.prepare('SELECT key, value FROM user_settings WHERE user_id = ? ORDER BY key'),
    getDraft: db.prepare(
      'SELECT id, target, payload, updated_at FROM drafts WHERE user_id = ? AND id = ?',
    ),
    putDraft: db.prepare(
      `INSERT INTO drafts (user_id, id, target, payload, updated_at) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT (user_id, id) DO UPDATE SET
         target = excluded.target, payload = excluded.payload, updated_at = excluded.updated_at`,
    ),
    deleteDraft: db.prepare('DELETE FROM drafts WHERE user_id = ? AND id = ?'),
    listDrafts: db.prepare(
      'SELECT id, target, payload, updated_at FROM drafts WHERE user_id = ? ORDER BY updated_at DESC, id',
    ),
    getTokens: db.prepare(
      `SELECT access_token_enc, refresh_token_enc, expires_at, refresh_expires_at
       FROM github_tokens WHERE user_id = ?`,
    ),
    setTokens: db.prepare(
      `INSERT INTO github_tokens
         (user_id, access_token_enc, refresh_token_enc, expires_at, refresh_expires_at)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT (user_id) DO UPDATE SET
         access_token_enc = excluded.access_token_enc,
         refresh_token_enc = excluded.refresh_token_enc,
         expires_at = excluded.expires_at,
         refresh_expires_at = excluded.refresh_expires_at`,
    ),
    clearTokens: db.prepare('DELETE FROM github_tokens WHERE user_id = ?'),
  }

  const toDraft = (row) =>
    row
      ? { id: row.id, target: row.target, payload: row.payload, updatedAt: row.updated_at }
      : null

  return {
    getSetting: (name) => statements.getSetting.get(userId, name)?.value ?? null,
    setSetting(name, value) {
      statements.setSetting.run(userId, name, value)
    },
    deleteSetting: (name) => statements.deleteSetting.run(userId, name).changes > 0,
    listSettings: () =>
      Object.fromEntries(statements.listSettings.all(userId).map((row) => [row.key, row.value])),

    getDraft: (id) => toDraft(statements.getDraft.get(userId, id)),
    putDraft({ id, target, payload }) {
      statements.putDraft.run(userId, id, target, payload, now())
    },
    deleteDraft: (id) => statements.deleteDraft.run(userId, id).changes > 0,
    listDrafts: () => statements.listDrafts.all(userId).map(toDraft),

    // Tokens are encrypted at rest and only ever returned to server code.
    getTokens() {
      const row = statements.getTokens.get(userId)
      if (!row) return null
      const secret = requireKey()
      return {
        accessToken: decrypt(secret, row.access_token_enc, aad),
        refreshToken: row.refresh_token_enc ? decrypt(secret, row.refresh_token_enc, aad) : null,
        expiresAt: row.expires_at,
        refreshExpiresAt: row.refresh_expires_at,
      }
    },
    setTokens({ accessToken, refreshToken = null, expiresAt = null, refreshExpiresAt = null }) {
      const secret = requireKey()
      statements.setTokens.run(
        userId,
        encrypt(secret, accessToken, aad),
        refreshToken ? encrypt(secret, refreshToken, aad) : null,
        expiresAt,
        refreshExpiresAt,
      )
    },
    clearTokens: () => statements.clearTokens.run(userId).changes > 0,
  }
}
