# Parauta

Parauta is a notebook-style app built for tablets and phones.

## Factory status

The factory automatically refreshes this status and proposes README changes in a pull request.

<!-- factory-status:start -->

### In progress

- [#21 Show the factory's state in the README](https://github.com/pablonete/parauta/issues/21) — In review
- [#23 Add unit tests](https://github.com/pablonete/parauta/issues/23) — In progress

### Blocked or awaiting owner action

- [#15 Install the self\-hosted instance on the owner's server](https://github.com/pablonete/parauta/issues/15) — Blocked
- [#16 Create an AI model deployment and provide its credentials](https://github.com/pablonete/parauta/issues/16) — Blocked
- [#17 Register the GitHub App](https://github.com/pablonete/parauta/issues/17) — Blocked
- [#19 Protect \`main\` with a ruleset](https://github.com/pablonete/parauta/issues/19) — Awaiting owner
- [#27 Reviewers attach phone and tablet screenshots](https://github.com/pablonete/parauta/issues/27) — Blocked
- [#30 Deploy the sample instance from \`main\`](https://github.com/pablonete/parauta/issues/30) — Blocked
- [#31 Health check and automatic rollback](https://github.com/pablonete/parauta/issues/31) — Blocked
- [#32 Test PRs on top of the ones merging ahead of them](https://github.com/pablonete/parauta/issues/32) — Blocked
- [#33 Publish a versioned release artifact](https://github.com/pablonete/parauta/issues/33) — Blocked
- [#34 Generic self\-hosting guide and install script](https://github.com/pablonete/parauta/issues/34) — Blocked
- [+32 more](https://github.com/pablonete/parauta/issues)

### Recently deployed

- No successful deployments recorded yet.
<!-- factory-status:end -->

## Development

Prerequisites:

- Node.js 22 or later
- npm

Install dependencies and start the Vite development server:

```sh
npm install
npm run dev
```

Start the minimal production server after building:

```sh
npm run build
npm run dev:server
```

Outside demo mode, `GET /api/notebooks` lists the owner's GitHub repositories that have issues enabled; the home page asks for the access token once and keeps it in the browser's local storage. During `npm run dev`, Vite proxies `/api` to the server on port 4173, so run `npm run dev:server` alongside it.

Set `PARAUTA_DEMO=1` to run in demo mode: the server serves synthetic notebooks, issues and comments (under `/api/notebooks`) and needs no GitHub token. E2E tests and the public sample deployment use it.

The GitHub endpoints under `/api/repos/:owner/:repo/issues` only answer requests whose `Host` header is allowed: `localhost`, `127.0.0.1` and `[::1]` by default. When serving under another name, set `PARAUTA_ALLOWED_HOSTS` to a comma-separated list of hostnames (any port) or `host:port` pairs, for example `PARAUTA_ALLOWED_HOSTS=parauta.example.com`. POST requests must send `Content-Type: application/json` and a same-origin `Origin`, if any.

### Restricting a self-hosted instance to its owner

A self-hosted instance acts with the owner's GitHub token, so only the owner may use it. Set `PARAUTA_ACCESS_TOKEN` to a long random secret (for example the output of `openssl rand -hex 32`) in the server's environment. Outside demo mode, the token-backed endpoints (`/api/notebooks`, `/api/repos/...` and `/api/auth/status`) then answer only requests that send `Authorization: Bearer <that secret>`; others get `401`. If the variable is unset, these endpoints answer `503` (fail closed) and the server logs a warning at startup. `/api/health`, `/api/mode` and the static files stay open, and demo mode (`PARAUTA_DEMO=1`) needs no access token because it holds no GitHub token. Keep the secret out of the repository and serve the instance over HTTPS, since the bearer token is sent on every request. This is a simple shared-secret guard; the planned GitHub App sign-in will replace it.

## Sample deployment

The public sample instance runs in demo mode as a Cloudflare Worker with static assets (`wrangler.jsonc`, `worker/index.js`). The `Deploy sample instance` workflow runs after `CI` succeeds on a push to `main`, builds that exact commit, deploys it, checks `/api/health` and rolls back to the previous version if the check fails. Deploys run one at a time and never move the instance to an older commit than the last deployed one (recorded as a GitHub deployment in the `sample` environment). Runs queue while another deploy is running, and a queued run for a commit older than the deployed one is skipped, so the instance only moves forward; a superseded commit is therefore never deployed after a newer one. If recording a deployment fails, the order check compares against the previous recorded commit until the next success. To enable it in a fork, set the repository secrets `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` and the repository variable `SAMPLE_URL` (the public URL of the Worker); without them the workflow skips the deploy.

## Verification

Run the complete local verification suite:

```sh
npm run verify
```

Visual tests (`e2e/visual.spec.ts`) compare screenshots of key screens at the phone and tablet viewports, in portrait and landscape. Run them alone with `npm run test:visual`. Update baselines only intentionally with `npm run test:visual:update`, and explain why in the PR.

Reviewers capture phone and tablet screenshots of the changed screens with `REVIEW_PATHS=/,/some/path npm run review:screenshots` (demo mode, synthetic data). It rebuilds the app first and fails if a path doesn't return an OK response. Each run clears `review-screenshots/` and writes one PNG per path and viewport (phone and tablet, portrait and landscape).

## AI provider (optional)

The server can call an OpenAI-compatible chat completions API for features such as AI summaries. It is disabled unless both `PARAUTA_AI_API_KEY` and `PARAUTA_AI_MODEL` are set in the server's environment. `PARAUTA_AI_BASE_URL` optionally overrides the default `https://api.openai.com/v1`. Requests time out after 60 seconds. Demo mode must never call the provider, even if these variables are set. See `server/ai-provider.js`.
