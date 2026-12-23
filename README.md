# Parauta

Parauta is a notebook for GitHub issues. Browse repositories as notebooks and issues as pages, then give feedback with comments, drawings and in-place annotations from a phone or tablet.

**Project stage:** early development. The app and its workflows are being built in public. The demo uses synthetic data; multi-user sign-in and several feedback features are still in progress.

## Follow progress

- [Issues and their planning statuses](https://github.com/pablonete/parauta/issues)
- [Milestones](https://github.com/pablonete/parauta/milestones)
- [Open pull requests](https://github.com/pablonete/parauta/pulls)

The status snapshot below is refreshed automatically. The live issue and pull request pages are the source of truth.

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

## How the project is built

Parauta is built almost entirely by agents using Takeoff, called **Cloud Projects** in the [GitHub Copilot app](https://github.com/features/copilot). See [GitHub's guide to Projects](https://docs.github.com/copilot/how-tos/github-copilot-app/working-with-projects).

The loop is simple: the owner refines issues and marks ready work `Todo`; an agent takes an unassigned `Todo` issue, opens a pull request, implements and verifies the change, and gets an independent review. Passing changes merge and deploy. Agents also improve the process through `agent-feedback` issues and updates to [`AGENTS.md`](AGENTS.md).

## Try it locally

You need Node.js 22 or later and npm. Start the server and app in two terminals:

```sh
npm install
PARAUTA_DEMO=1 npm run dev:server
```

In another terminal, run:

```sh
npm run dev
```

Open [http://localhost:5173](http://localhost:5173). Demo mode needs no GitHub token and uses synthetic notebooks, issues and comments.

Run the full check suite with `npm run verify`.

## Public demo

The public sample is designed to use demo mode and synthetic data only. **Coming soon:** this repository does not yet have a successful public sample deployment recorded.

## Self-hosting and technical details

<details>
<summary>Server access and configuration</summary>

A self-hosted instance acts with the owner's GitHub token, so only the owner may use it. Set `PARAUTA_ACCESS_TOKEN` to a long random secret (for example the output of `openssl rand -hex 32`) in the server's environment. Outside demo mode, the token-backed endpoints (`/api/notebooks`, `/api/recent-issues`, `/api/repos/...` and `/api/auth/status`) then answer only requests that send `Authorization: Bearer <that secret>`; others get `401`. If the variable is unset, these endpoints answer `503` (fail closed) and the server logs a warning at startup. `/api/health`, `/api/mode` and the static files stay open, and demo mode (`PARAUTA_DEMO=1`) needs no access token because it holds no GitHub token. Keep the secret out of the repository and serve the instance over HTTPS, since the bearer token is sent on every request. This is a simple shared-secret guard; the planned GitHub App sign-in will replace it.

The server allows `localhost`, `127.0.0.1` and `[::1]` by default. To use another hostname, configure `PARAUTA_ALLOWED_HOSTS` with the allowed hostname or `host:port`. `POST` requests require JSON and, when provided, a same-origin `Origin` header.

Image comments use `POST /api/repos/:owner/:repo/issues/:number/comments/images`. Requests accept an optional comment body, a client-generated `requestId`, and up to 10 PNG, JPEG or GIF attachments (10 MB each; 20 MB total). The server uses the local `gh` authentication to attach images. It checks a hidden request marker before and after posting so retries do not duplicate a comment; a partial upload fails instead of silently appearing complete.

The optional OpenAI-compatible provider is disabled unless `PARAUTA_AI_API_KEY` and `PARAUTA_AI_MODEL` are configured. `PARAUTA_AI_BASE_URL` can override the default endpoint. Demo mode never calls the provider.

</details>

<details>
<summary>Deployment</summary>

The public sample instance runs in demo mode as a Cloudflare Worker with static assets (`wrangler.jsonc`, `worker/index.js`). The `Deploy sample instance` workflow runs after `CI` succeeds on a push to `main`, builds that exact commit, deploys it, checks `/api/health` and rolls back to the previous version if the check fails and opens an `agent-feedback` issue (the check is `.github/scripts/health-check.js`, unit-tested). Deploys run one at a time and never move the instance to an older commit than the last deployed one (recorded as a GitHub deployment in the `sample` environment). Runs queue while another deploy is running, and a queued run for a commit older than the deployed one is skipped, so the instance only moves forward; a superseded commit is therefore never deployed after a newer one. If recording a deployment fails, the order check compares against the previous recorded commit until the next success. To enable it in a fork, set the repository secrets `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` and the repository variable `SAMPLE_URL` (the public URL of the Worker); without them the workflow skips the deploy.

## Release image

Every commit on `main` that passes CI is published as a container image to `ghcr.io/pablonete/parauta` by the `Publish release image` workflow (`Dockerfile`), tagged `sha-<full commit sha>` and `latest`. A self-hosted server pulls it on a schedule and restarts when the digest changes:

```sh
docker pull ghcr.io/pablonete/parauta:latest
docker run -d --init --name parauta -p 127.0.0.1:4173:4173 \
  -e GH_TOKEN=YOUR_GITHUB_TOKEN -e PARAUTA_ACCESS_TOKEN=YOUR_SECRET -e PARAUTA_ALLOWED_HOSTS=parauta.example.com \
  ghcr.io/pablonete/parauta:latest
```

The image listens on `0.0.0.0:4173` inside the container (`HOST`, `PORT`) and has a Docker health check on `/api/health`. Outside demo mode the server needs a GitHub token: set `GH_TOKEN` (or `GITHUB_TOKEN`) in the container environment, since the image has no `gh` CLI to sign in with. Posting images in comments runs `gh issue comment --attach`, so it also needs a derived image that installs `gh`; everything else works without it. To update, pull and recreate the container (`docker rm -f` then `docker run`); `docker restart` keeps running the old image. To roll back, run an earlier `sha-` tag. `latest` only ever moves forward to a newer commit. Set the package visibility to public in GitHub's package settings for anonymous pulls.

</details>
