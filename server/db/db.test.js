// @vitest-environment node

import assert from 'node:assert/strict'
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { test } from 'vitest'

import { createAuthStore } from './auth-store.js'
import { sha256Hex } from './crypto.js'
import { openDatabase } from './database.js'
import { createUserStore } from './user-store.js'

const tokenKey = Buffer.alloc(32, 7).toString('base64')

function setup() {
  const db = openDatabase()
  let time = 1_000_000
  const clock = { now: () => time, advance: (ms) => (time += ms) }
  const auth = createAuthStore(db, { now: clock.now })
  const userA = auth.upsertUserByGithubId({ githubId: 1, login: 'alice' })
  const userB = auth.upsertUserByGithubId({ githubId: 2, login: 'bob' })
  const store = (user) => createUserStore(db, user.id, { tokenKey, now: clock.now })
  return { db, clock, auth, userA, userB, a: store(userA), b: store(userB), store }
}

const userTables = ['github_tokens', 'sessions', 'user_settings', 'drafts']

// Everything the user owns, as raw rows, to detect any change.
const snapshot = (db, user) =>
  Object.fromEntries(
    userTables.map((table) => [
      table,
      db.prepare(`SELECT * FROM ${table} WHERE user_id = ? ORDER BY 1, 2`).all(user.id),
    ]),
  )

function seed({ db, auth, clock }, user, label) {
  const store = createUserStore(db, user.id, { tokenKey, now: clock.now })
  store.setSetting('theme', `${label}-dark`)
  store.setSetting('notebook', `${label}/repo`)
  store.putDraft({ id: 'd1', target: 'o/r#1', payload: `${label}-draft` })
  store.setTokens({ accessToken: `${label}-access`, refreshToken: `${label}-refresh`, expiresAt: 5 })
  auth.createSession({ userId: user.id, expiresAt: clock.now() + 1000 })
}

test('migrations are idempotent and track the schema version', () => {
  const { db } = setup()
  assert.equal(db.prepare('PRAGMA user_version').get().user_version, 1)
  assert.equal(db.prepare('PRAGMA foreign_keys').get().foreign_keys, 1)
})

test('opens a database one version ahead (rollback) but refuses anything further ahead', () => {
  const directory = mkdtempSync(path.join(tmpdir(), 'parauta-db-'))
  try {
    const file = path.join(directory, 'test.db')
    const db = openDatabase(file)
    db.exec('PRAGMA user_version = 2')
    db.close()
    const reopened = openDatabase(file)
    assert.equal(reopened.prepare('PRAGMA user_version').get().user_version, 2)
    reopened.exec('PRAGMA user_version = 3')
    reopened.close()
    assert.throws(() => openDatabase(file), /newer version/)
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
})

test('a token row copied to another user cannot be decrypted', () => {
  const { a, b, db, userA, userB } = setup()
  a.setTokens({ accessToken: 'x' })
  db.prepare(
    `INSERT INTO github_tokens
     SELECT ?, access_token_enc, refresh_token_enc, expires_at, refresh_expires_at
     FROM github_tokens WHERE user_id = ?`,
  ).run(userB.id, userA.id)
  assert.throws(() => b.getTokens())
})

test('settings and drafts with the same keys never cross users', () => {
  const ctx = setup()
  seed(ctx, ctx.userA, 'a')
  seed(ctx, ctx.userB, 'b')
  assert.equal(ctx.a.getSetting('theme'), 'a-dark')
  assert.equal(ctx.b.getSetting('theme'), 'b-dark')
  assert.deepEqual(ctx.a.listSettings(), { notebook: 'a/repo', theme: 'a-dark' })
  assert.equal(ctx.a.getDraft('d1').payload, 'a-draft')
  assert.equal(ctx.b.getDraft('d1').payload, 'b-draft')
  assert.deepEqual(
    ctx.b.listDrafts().map((draft) => draft.payload),
    ['b-draft'],
  )
  assert.equal(ctx.a.getTokens().accessToken, 'a-access')
  assert.equal(ctx.b.getTokens().accessToken, 'b-access')
  assert.equal(ctx.store(ctx.userA).getSetting('missing'), null)
})

// A new userStore method must be added here, or the test below fails.
const scenarios = {
  getSetting: ['theme'],
  setSetting: ['theme', 'changed'],
  deleteSetting: ['theme'],
  listSettings: [],
  getDraft: ['d1'],
  putDraft: [{ id: 'd1', target: 'o/r#2', payload: 'changed' }],
  deleteDraft: ['d1'],
  listDrafts: [],
  getTokens: [],
  setTokens: [{ accessToken: 'changed', refreshToken: 'changed' }],
  clearTokens: [],
}

test('every userStore method is covered by the isolation scenarios', () => {
  const { a } = setup()
  assert.deepEqual(Object.keys(a).sort(), Object.keys(scenarios).sort())
})

for (const [method, args] of Object.entries(scenarios)) {
  test(`userStore.${method} never touches another user's rows`, () => {
    for (const [actor, other] of [
      ['a', 'userB'],
      ['b', 'userA'],
    ]) {
      const ctx = setup()
      seed(ctx, ctx.userA, 'a')
      seed(ctx, ctx.userB, 'b')
      const before = snapshot(ctx.db, ctx[other])
      ctx[actor][method](...args)
      assert.deepEqual(snapshot(ctx.db, ctx[other]), before)
    }
  })
}

test('deleting a user removes only that user’s data', () => {
  const ctx = setup()
  seed(ctx, ctx.userA, 'a')
  seed(ctx, ctx.userB, 'b')
  const before = snapshot(ctx.db, ctx.userB)
  assert.equal(ctx.auth.deleteUser(ctx.userA.id), true)
  assert.deepEqual(snapshot(ctx.db, ctx.userA), {
    github_tokens: [],
    sessions: [],
    user_settings: [],
    drafts: [],
  })
  assert.deepEqual(snapshot(ctx.db, ctx.userB), before)
  assert.equal(ctx.auth.deleteUser(ctx.userA.id), false)
})

test('userStore needs a valid user id', () => {
  const { db } = setup()
  assert.throws(() => createUserStore(db, undefined), TypeError)
  assert.throws(() => createUserStore(db, '1; DROP TABLE users'), TypeError)
})

test('upsertUserByGithubId keys users by GitHub id, so a new login keeps the user', () => {
  const { auth, userA } = setup()
  const renamed = auth.upsertUserByGithubId({ githubId: 1, login: 'alice-renamed' })
  assert.equal(renamed.id, userA.id)
  assert.equal(renamed.login, 'alice-renamed')
})

test('resolveSession returns only the owner and rejects unknown, expired and revoked sessions', () => {
  const { auth, clock, userA, userB } = setup()
  const first = auth.createSession({ userId: userA.id, expiresAt: clock.now() + 1000 })
  const second = auth.createSession({ userId: userB.id, expiresAt: clock.now() + 1000 })
  assert.equal(auth.resolveSession(sha256Hex(first.sessionId)).id, userA.id)
  assert.equal(auth.resolveSession(sha256Hex(second.sessionId)).id, userB.id)
  assert.equal(auth.resolveSession(sha256Hex('unknown')), null)
  assert.equal(auth.resolveSession(first.sessionId), null, 'the raw id is not the stored hash')

  clock.advance(1001)
  assert.equal(auth.resolveSession(sha256Hex(first.sessionId)), null)
})

test('revokeSession affects only the given session', () => {
  const { auth, clock, userA, userB } = setup()
  const expiresAt = clock.now() + 1000
  const a1 = auth.createSession({ userId: userA.id, expiresAt })
  const a2 = auth.createSession({ userId: userA.id, expiresAt })
  const b1 = auth.createSession({ userId: userB.id, expiresAt })
  assert.equal(auth.revokeSession(sha256Hex(a1.sessionId)), true)
  assert.equal(auth.revokeSession(sha256Hex(a1.sessionId)), false)
  assert.equal(auth.resolveSession(sha256Hex(a1.sessionId)), null)
  assert.equal(auth.resolveSession(sha256Hex(a2.sessionId)).id, userA.id)
  assert.equal(auth.resolveSession(sha256Hex(b1.sessionId)).id, userB.id)
})

test('session ids are random and only their hash is stored', () => {
  const { auth, db, clock, userA } = setup()
  const expiresAt = clock.now() + 1000
  const first = auth.createSession({ userId: userA.id, expiresAt })
  const second = auth.createSession({ userId: userA.id, expiresAt })
  assert.notEqual(first.sessionId, second.sessionId)
  const stored = db.prepare('SELECT id_hash FROM sessions').all().map((row) => row.id_hash)
  assert.ok(!stored.includes(first.sessionId))
  assert.ok(stored.includes(sha256Hex(first.sessionId)))
})

test('login state is single-use, expires and is stored hashed', () => {
  const { auth, db, clock } = setup()
  auth.createLoginState({ state: 'state-1', verifier: 'verifier-1' })
  auth.createLoginState({ state: 'state-2', verifier: 'verifier-2' })
  assert.equal(auth.consumeLoginState('state-1'), 'verifier-1')
  assert.equal(auth.consumeLoginState('state-1'), null)
  assert.equal(auth.consumeLoginState('unknown'), null)
  assert.deepEqual(
    db.prepare('SELECT state_hash FROM oauth_states ORDER BY state_hash').all().map((r) => r.state_hash),
    [sha256Hex('state-1'), sha256Hex('state-2')].sort(),
  )
  clock.advance(10 * 60 * 1000 + 1)
  assert.equal(auth.consumeLoginState('state-2'), null)
})

test('GitHub tokens are encrypted at rest', () => {
  const { a, db } = setup()
  const access = 'plain-a'
  const refresh = 'plain-r'
  a.setTokens({ accessToken: access, refreshToken: refresh })
  const row = db.prepare('SELECT * FROM github_tokens').get()
  const stored = JSON.stringify(row)
  assert.ok(!stored.includes('plain-a') && !stored.includes('plain-r'))
  assert.deepEqual(
    { access: a.getTokens().accessToken, refresh: a.getTokens().refreshToken },
    { access, refresh },
  )
  a.setTokens({ accessToken: access })
  const again = db.prepare('SELECT access_token_enc FROM github_tokens').get()
  assert.notEqual(again.access_token_enc, row.access_token_enc, 'a fresh IV is used each time')
})

test('tokens cannot be stored or read without a valid key, or with a wrong one', () => {
  const { db, userA, a } = setup()
  a.setTokens({ accessToken: 'secret' })
  assert.throws(() => createUserStore(db, userA.id).getTokens())
  assert.throws(() => createUserStore(db, userA.id, { tokenKey: 'short' }))
  const other = createUserStore(db, userA.id, { tokenKey: Buffer.alloc(32, 9).toString('base64') })
  assert.throws(() => other.getTokens())
})

test('only users and oauth_states lack a user_id foreign key with ON DELETE CASCADE', () => {
  const { db } = setup()
  const exempt = ['oauth_states', 'users']
  const tables = db
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'")
    .all()
    .map((row) => row.name)
    .sort()
  assert.deepEqual(tables, [...userTables, ...exempt].sort())
  for (const table of tables.filter((name) => !exempt.includes(name))) {
    const keys = db.prepare(`PRAGMA foreign_key_list(${table})`).all()
    assert.ok(
      keys.some(
        (key) => key.from === 'user_id' && key.table === 'users' && key.on_delete === 'CASCADE',
      ),
      `${table} needs a user_id foreign key with ON DELETE CASCADE`,
    )
  }
})

const serverDirectory = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

function serverFiles(directory = serverDirectory) {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(directory, entry.name)
    if (entry.isDirectory()) return serverFiles(full)
    return entry.name.endsWith('.js') ? [full] : []
  })
}

const relative = (file) => path.relative(serverDirectory, file).split(path.sep).join('/')

test('only server/db imports the SQLite driver', () => {
  const driver = /['"`](node:)?sqlite3?['"`]|better-sqlite3/
  const offenders = serverFiles()
    .filter((file) => !relative(file).startsWith('db/'))
    .filter((file) => driver.test(readFileSync(file, 'utf8')))
    .map(relative)
  assert.deepEqual(offenders, [])
})

test('only the auth routes and middleware (server/auth) import the auth store', () => {
  const offenders = serverFiles()
    .filter((file) => !/^(db|auth)\//.test(relative(file)))
    .filter((file) => /auth-store|createAuthStore/.test(readFileSync(file, 'utf8')))
    .map(relative)
  assert.deepEqual(offenders, [])
})
