# Auth and user model (design)

Status: proposal for epic #12. Implementation is split into #67 (SQLite user store) and #68 (GitHub App sign-in). Registering the app is the owner's manual step (#17). The SQLite store (#67) is implemented in `server/db/` and is not wired into the server yet; the rest is not implemented.

## Goals and non-goals

- Several people can use one Parauta instance, each acting only with their own GitHub permissions.
- No user can read or change another user's state, tokens or sessions.
- Keep it small: GitHub is the source of truth for notebooks, pages and comments. Parauta stores only what GitHub cannot: sessions, tokens and per-user UI state.
- Non-goals: passwords, our own identity provider, teams or sharing inside Parauta, storing issue content.

## Today

The server (`server/server.js`) is a single-user Node `http` server. It acts with one GitHub token from `GH_TOKEN`/`GITHUB_TOKEN` or `gh auth token` (`server/github-token.js`). Non-demo API requests are guarded by a shared bearer secret (`PARAUTA_ACCESS_TOKEN`, `checkAccess`). Demo mode serves synthetic data and holds no token. Image comments shell out to `gh issue comment --attach` with that same token (`server/attachments.js`). The client keeps the access token and the hidden/added notebook lists (`src/notebook-prefs.ts`) in `localStorage`; no drafts are persisted today. Two pieces of server state are process-wide and would be shared between users: the in-flight map in `createAttachmentPoster` (keyed by `requestId` only) and the rate-limit `blockedUntil` in `createGitHubClient`.

## GitHub App sign-in flow

A GitHub App (not an OAuth App) with **user-to-server** tokens, so every API call is made as the signed-in user, limited to what both the user and the app installation can access.

1. The client calls `GET /api/auth/login`. The server creates a random `state` (and a PKCE verifier), stores it in a short-lived (10 min), single-use row bound to the browser via an `HttpOnly` cookie, and redirects to GitHub's authorize URL.
2. GitHub redirects to `GET /api/auth/callback?code&state`. The server checks the `state` against the cookie and row, then exchanges the `code` (plus the app's client secret and the PKCE verifier) for a user access token and refresh token.
3. The server calls `GET /user` with that token to learn the stable numeric GitHub user id and login. It upserts the user row keyed by the **GitHub user id** (never by login, which can change).
4. The server creates a session: a random 256-bit id sent as a `Secure`, `HttpOnly`, `SameSite=Lax` cookie. Only a SHA-256 hash of it is stored. Sessions expire (proposal: 30 days sliding, 90 days absolute) and can be revoked.
5. `POST /api/auth/logout` deletes the session. `GET /api/auth/me` returns the login and avatar for the UI.

Token handling:

- GitHub user tokens expire (8 hours) and come with refresh tokens (6 months). The server refreshes on demand, rotating the stored pair, under a per-user lock so concurrent requests do not use a refresh token twice.
- Tokens are encrypted at rest (AES-256-GCM) with a key from the environment, `PARAUTA_TOKEN_KEY`. They never reach the browser, logs or error messages (AGENTS.md section 8).
- If a refresh fails (revoked or expired), the session is marked signed out and the API answers `401`; the client sends the user back through login.
- Callback URL, client id and secret come from environment variables (`PARAUTA_GITHUB_CLIENT_ID`, `PARAUTA_GITHUB_CLIENT_SECRET`, `PARAUTA_BASE_URL`). Real values are never committed.
- Requested permissions: issues read/write, repository metadata read, and user identity read. Nothing else.

CSRF: the existing checks stay (allowed `Host`, JSON `Content-Type`, same-origin `Origin` on POST). With cookie auth they become essential, because the browser now attaches credentials automatically.

## Per-user state model

SQLite (#67), one file, accessed with the built-in synchronous `node:sqlite` driver, with `PRAGMA foreign_keys = ON` and versioned migrations.

| Table | Purpose | Key columns |
| --- | --- | --- |
| `users` | One row per GitHub account | `id` (internal), `github_id` (unique), `login`, `created_at` |
| `github_tokens` | Encrypted user-to-server tokens | `user_id` (PK, FK), `access_token_enc`, `refresh_token_enc`, `expires_at`, `refresh_expires_at` |
| `sessions` | Browser sessions | `id_hash` (PK), `user_id` (FK), `created_at`, `expires_at`, `revoked_at` |
| `oauth_states` | Pending logins | `state_hash` (PK), `verifier`, `expires_at`, `used_at` |
| `user_settings` | Per-user preferences (for example last notebook, layout) | `user_id` (FK), `key`, `value`; PK (`user_id`, `key`) |
| `drafts` (later, optional) | Unsent comments and drawings so they follow the user across devices | `user_id` (FK), `id`, `target`, `payload`, `updated_at` |

Rules:

- Everything user-owned carries `user_id` and is deleted with the user (`ON DELETE CASCADE`).
- GitHub content (issues, comments, images) is never copied into the store. It is always fetched with the caller's token, so GitHub enforces repository access.
- Notebooks and pages are not "owned" by a Parauta user; two users opening the same repository each see what their own GitHub token allows.

## Data isolation

Layers, from strongest to weakest:

1. **Identity comes only from the session.** A request handler never takes a user id from the URL, body or header. Middleware resolves the cookie to a `user` and passes it down; no session means `401` before any handler runs.
2. **Two data-access APIs, nothing else.** The database driver is imported only by the `server/db/` module; #67 enforces this with an import-scan test (fails if any other file under `server/` imports the driver) and also extends `eslint.config.js` to cover `server/**/*.js` with a `no-restricted-imports` rule, since the current config only lints `ts`/`tsx`.
   - `userStore(userId)`, created per request from the session. Its methods always add `WHERE user_id = ?` and take no user id argument. It covers `user_settings`, `drafts` and `github_tokens` (read/refresh of the caller's own tokens).
   - `authStore`, a small, named, unscoped API used only by the auth middleware and the login routes. Its exact methods: `createLoginState`, `consumeLoginState`, `upsertUserByGithubId`, `createSession`, `resolveSession(idHash)` (returns the one user it belongs to), `revokeSession`, `deleteUser`. Its callers are limited to the auth routes and middleware (import-scan test), and each method has isolation tests: `resolveSession` with another user's or an unknown hash returns nothing, `revokeSession` only affects the given session, and `consumeLoginState` is single-use.
3. **GitHub is the second authority.** Every GitHub call uses the caller's own token (the `tokenProvider` becomes per-request). A user can never reach a repository their token cannot see, even if our checks had a bug.
4. **No shared mutable state without the user.** Any server-side cache (for example the recent-issues list) is keyed by `user_id`. The two existing shared pieces are handled explicitly:
   - **GitHub client:** created per user (or per token), so `blockedUntil` rate-limit state only blocks the user whose token was limited. Alternatively the state is a map keyed by `user_id`.
   - **Attachment poster:** the `inFlight` map key becomes `userId:owner/repo#number:requestId`, and the hidden marker lookup already runs with the caller's own token. The poster is created per request or takes the user's token and `gh` environment per call; no token is kept in shared state.
5. **Hardened sessions**: hashed ids, expiry, revocation, `SameSite` cookies, new session id at login to prevent fixation.

### How it is tested

- **Store tests (#67):** create users A and B with overlapping keys (same settings key, same draft target). Assert A's reads, updates and deletes never touch B's rows, in both directions, and that deleting A leaves B untouched. A generic test iterates over every method of `userStore` so a new method must be covered.
- **Schema test:** introspect SQLite and fail if any table other than the exact allow-list `users` (the root) and `oauth_states` (pre-login, no user yet) lacks a `user_id` foreign key with `ON DELETE CASCADE`. `sessions` and `github_tokens` are user-owned and are not exempt.
- **Import-scan tests:** the driver is imported only by `server/db/`, and `authStore` only by the auth routes and middleware.
- **Server tests (`server/server.test.js`):** with two signed-in fake sessions and a fake GitHub (`fetchImpl`), assert each request is made with that user's own token (A's token never appears in B's calls), that a missing, expired, revoked or tampered cookie gets `401`, that a spoofed user id in URL, body or header is ignored, and that the OAuth `state` is single-use and bound to the browser.
- **Shared-state tests:** user A hitting a GitHub rate limit does not make user B's requests fail; users A and B posting an image comment with the same `requestId` at the same time each get their own comment posted (two separate GitHub calls with their own tokens), and a retry by A never returns B's comment.
- **Secret handling tests:** token values never appear in responses, logs or error bodies, and ciphertext in the database differs from plaintext.
- **E2E:** two browser contexts signed in as different demo users see different notebooks and settings, at phone and tablet sizes like the rest of the suite (AGENTS.md section 6).
- Real GitHub is never called in tests; the app is faked at the HTTP layer.

## Fit with the existing server

- Keep the `createServer({ ... })` injection style. Add `store` (SQLite handle) and replace `tokenProvider` with a per-user provider; tests keep passing fakes.
- Replace `checkAccess` (shared bearer secret) with a `requireSession` check. `/api/health`, `/api/mode` and static files stay open. `/api/auth/login`, `/callback` and `/logout` are new open routes.
- `/api/auth/status` keeps its meaning (is a token available?) but answers per session.
- `/api/mode` also reports whether sign-in is required so the client knows whether to show a sign-in screen.
- **Demo mode is unchanged:** no sign-in, no database, no token, synthetic data only. It must never read the client secret or the token key.
- **Single-owner self-hosting could stay possible.** A mode that keeps today's token-from-`gh` behaviour would serve people who do not want a GitHub App. Whether to keep it long term is an open question.
- Client: drop the stored access token in favour of the cookie, and clear it on sign-in. The hidden/added notebook lists in `localStorage` (`src/notebook-prefs.ts`) are shared by everyone using the same browser profile, so they become namespaced by GitHub user id (and cleared on sign-out) until they move to `user_settings`; `fetch` uses `credentials: 'same-origin'`. A `401` routes to the sign-in screen.
- The worker (`worker/`) is unaffected.
- Deployment: the SQLite file lives on a persistent volume outside the image. Migrations must be backward compatible for one release (expand, then contract) so the existing rollback can still open the database.

## Migration plan

1. #67: SQLite store, migrations, `userStore`, isolation tests. No behaviour change yet.
2. #17 (owner): register the GitHub App, set the secrets, and install the app on the accounts or repositories users want to use (a user-to-server token only reaches repositories where the app is installed).
3. #68: sign-in flow, sessions, per-request tokens, client sign-in screen, replace the shared secret. Update the README (self-hosting section and the note that sign-in will replace the shared-secret guard).
4. Follow-ups: per-user image-comment upload (see open questions), settings sync, drafts sync.

## Open questions for the owner

Questions 1, 3 and 4 block parts of #17 and #68 as noted; question 6 is answered; the rest can be answered later with the proposal applied by default.

1. **Who may sign in?** (blocks #68) Anyone with a GitHub account who installs the app, or only an allow-list of GitHub logins or an organisation? Proposal: allow-list by default for self-hosted instances.
2. **Keep single-user mode?** Should the `gh auth` token + shared secret mode remain after sign-in ships, or be removed?
3. **Image comments.** (blocks #68's image path only) GitHub has no documented REST image upload; today the server runs `gh issue comment --attach`. With per-user tokens we would run `gh` with the user's token in its environment (one process per request, no shared state). Is that acceptable, or should images wait for a different mechanism?
4. **App visibility.** (blocks #17) Should the GitHub App be public (anyone can install) or private to the owner's account?
5. **Session lifetime.** Is 30 days sliding / 90 days absolute right?
6. **Database driver.** Answered by the owner: Node's built-in `node:sqlite` (no new dependency, no native build). It needs Node 22.13 or later.
7. **Draft sync across devices** is optional. Include it in the first multi-user release or defer it?
8. **Account deletion.** Is "sign out and delete my data" required for the first release?
