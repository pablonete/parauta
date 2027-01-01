# Parauta

Parauta is a notebook for GitHub issues, made for phones and tablets. Each repository is a notebook and each issue is a page.

**Works today:** browse notebooks, recently updated issues and issue pages, in a demo with synthetic data or against your own GitHub account when self-hosted, and draw on a page with a pen or a finger in a temporary layer, or paste a PNG, JPEG, or WebP screenshot to annotate instead of the page text (drawings, pasted screenshots and numbered comments are discarded when leaving the page or changing history; a drawing or pasted screenshot is attached to your reply as a PNG over the page text, or over the pasted screenshot, as it looked when you posted; *Add numbered comment* pins numbered comments on the image, and the reply lists each number with its text and position). When self-hosted, you can also reply to an issue with a typed comment (preview, then post); you can also select text on a page and add a comment on it, which goes into the reply as the quoted text followed by your comment, numbered, with a highlighted screenshot of the selected area attached (the first 10 images of a reply; if the server has no `gh`, the reply is posted as text only). A counter such as *1 💬* next to the preview button shows how much feedback the reply carries. If the issue was assigned to someone else before it reached you, *Reply back* is the default: it posts your reply and assigns the issue back to that person; the dropdown next to it lets you post a plain *Reply* instead.

**Plugins:** add the GitHub topic `parauta-plugin-diagram` to a repository and its pages render fenced `mermaid` blocks as diagrams (bundled Mermaid, strict security level); numbered comments can be pinned on them.

**Video:** with the topic `parauta-plugin-video`, a line holding only an `https` link to a direct media file (`.mp4`, `.webm`, …) plays inline, and **Comment at current time** starts your reply with the position, such as `0:05 this photo should last longer`. Drawing or adding a numbered comment pauses the video and keeps the frame you marked, and the attached image shows that frame even if you play or scrub afterwards; marking a different frame asks before discarding the earlier marks. The frame is included when the video host allows it via CORS; otherwise the player appears black, and the reply preview says so. Other links stay plain text.

**Wikimedia Commons videos:** with the topic `parauta-plugin-commons`, add a line such as `commons: ocean rescue` to an issue body to search Commons for video clips and license metadata. Search terms are sent to Wikimedia Commons. Results use the same inline player and timestamped reply control as the video plugin.

**Embedded app:** with the topic `parauta-plugin-app`, a line holding only an `https` link shows that app in a sandboxed frame (scripts and forms allowed, no access to Parauta), with **Comment on this app** and an open-in-new-tab link. Some sites refuse to be framed; use the new-tab link for those. Screenshots of the frame's content are not included in drawing exports.

**Planned:** other ways to annotate the page image, such as highlights or shapes (drawing, text comments, numbered comments and pasted screenshots already work), more page plugins on the plugin system ([contract](docs/plugin-contract.md)), plus multi-user sign-in. Follow the open issues below for what is coming.

**Project stage:** early development. The app and its workflows are being built in public.

## Follow progress

- [Issues and their planning statuses](https://github.com/pablonete/parauta/issues)
- [Milestones](https://github.com/pablonete/parauta/milestones)
- [Open pull requests](https://github.com/pablonete/parauta/pulls)

The snapshot below is refreshed by an automated workflow, but it may be out of date. The live issue and pull request pages are the source of truth.

<!-- factory-status:start -->

### In progress

- No issues are currently in progress.

### Blocked or awaiting owner action

- [#15 Install the self\-hosted instance on the owner's server](https://github.com/pablonete/parauta/issues/15) — Awaiting owner
- [#16 Create an AI model deployment and provide its credentials](https://github.com/pablonete/parauta/issues/16) — Awaiting owner
- [#17 Register the GitHub App](https://github.com/pablonete/parauta/issues/17) — Awaiting owner
- [#19 Protect \`main\` with a ruleset](https://github.com/pablonete/parauta/issues/19) — Awaiting owner
- [#59 Summarize comments in the history panel](https://github.com/pablonete/parauta/issues/59) — Blocked
- [#68 Sign in with the GitHub App](https://github.com/pablonete/parauta/issues/68) — Blocked

### Factory metrics

- Median issue lead time (last 90 days): 0.8 days.
- Median CI duration (last 30 runs): 1m 47s.
- Failed deploy workflow runs (last 30 days): 0.

#### Unblocked Todo issues without recent updates

- No unblocked Todo issues are waiting.

#### Slowest recent CI runs

- [d54223d](https://github.com/pablonete/parauta/actions/runs/53062772614) — 4m 58s
- [63a39f5](https://github.com/pablonete/parauta/actions/runs/53067592979) — 2m 20s
- [1a848fc](https://github.com/pablonete/parauta/actions/runs/53066613289) — 2m 19s
- [1906bb9](https://github.com/pablonete/parauta/actions/runs/53060756705) — 2m 18s
- [a4a6167](https://github.com/pablonete/parauta/actions/runs/53066584791) — 2m 12s

### Recently deployed

- [9585d21](https://github.com/pablonete/parauta/commit/9585d21589e7f2366e9b83911f64ecbb3b89d850) — 2027-01-01
- [d286765](https://github.com/pablonete/parauta/commit/d286765aba25f876ef67b08c4bb4d55bc367ec72) — 2027-01-01
- [63a39f5](https://github.com/pablonete/parauta/commit/63a39f5ec4a8af61b24579f7f387d624e566c237) — 2027-01-01
- [1a848fc](https://github.com/pablonete/parauta/commit/1a848fc04dacd890c03df6e395acdbae1ee859c9) — 2027-01-01
- [a4a6167](https://github.com/pablonete/parauta/commit/a4a6167645f45178c2b7c19d597b0e060c1a7112) — 2027-01-01
<!-- factory-status:end -->

The snapshot tracks the median time from issue opening to closure (excluding epics and not-planned issues), the median duration of recent successful main-branch CI runs (ignoring README snapshot commits, so merging the bot PR does not change the metrics), failed deploy workflow runs, and the unblocked Todo issues with the oldest last update. Days since last update is only a proxy for time waiting in Todo, because GitHub does not record when an issue moved to Todo. It opens an `agent-feedback` issue when an unblocked Todo issue has not been updated for at least 14 days or the median CI duration is at least 10 minutes across at least 10 runs, and does not reopen one that is open or was closed in the last 30 days. The deploy workflow continues to open an issue for a failed deployment health check.

## How the project is built

Parauta is built almost entirely by agents using Takeoff, called **Cloud Projects** in the [GitHub Copilot app](https://github.com/features/copilot). See [GitHub's guide to Projects](https://docs.github.com/copilot/how-tos/github-copilot-app/working-with-projects).

The loop is simple: every request starts in `Backlog` until the owner approves it; the owner refines issues and marks ready work `Todo`; an agent takes an unassigned `Todo` issue, opens a pull request, implements and verifies the change, and gets an independent review. Passing changes merge and deploy. Agents also improve the process through `agent-feedback` issues and updates to [`AGENTS.md`](AGENTS.md). The full issue request and approval flow is documented in [`docs/issue-workflow.md`](docs/issue-workflow.md).

## Try it locally

You need Node.js 22.13 or later (the user store uses the built-in `node:sqlite`) and npm. Install dependencies once:

```sh
npm install
```

Then start the server and the app in two terminals. First, the server in demo mode:

```sh
PARAUTA_DEMO=1 npm run dev:server
```

Then, in another terminal, the Vite development server (it proxies `/api` to the server on port 4173):

```sh
npm run dev
```

Open [http://localhost:5173](http://localhost:5173). Demo mode needs no GitHub token and uses synthetic notebooks, issues and comments.

To run the minimal production server instead, build first (`npm run build`), then `npm run dev:server`. Without `PARAUTA_DEMO=1` the server needs a GitHub token and an access token (see below); it will not run against your account otherwise.

Run the full check suite with `npm run verify`.

## Public demo

The public sample is designed to use demo mode and synthetic data only. **Coming soon:** this repository does not yet have a successful public sample deployment recorded.

## Self-hosting and technical details

<details>
<summary>Server access and configuration</summary>

Outside demo mode, `GET /api/notebooks` lists the owner's GitHub repositories that have issues enabled; the home page asks for the access token once and keeps it in the browser's local storage. During `npm run dev`, Vite proxies `/api` to the server on port 4173, so run `npm run dev:server` alongside it.

Set `PARAUTA_DEMO=1` to run in demo mode: the server serves synthetic notebooks, issues and comments (under `/api/notebooks`) and needs no GitHub token. E2E tests and the public sample deployment use it.

The GitHub endpoints under `/api/repos/:owner/:repo/issues` only answer requests whose `Host` header is allowed: `localhost`, `127.0.0.1` and `[::1]` by default. When serving under another name, set `PARAUTA_ALLOWED_HOSTS` to a comma-separated list of hostnames (any port) or `host:port` pairs, for example `PARAUTA_ALLOWED_HOSTS=parauta.example.com`. POST requests must send `Content-Type: application/json` and a same-origin `Origin`, if any.

### Restricting a self-hosted instance to its owner

A self-hosted instance acts with the owner's GitHub token, so only the owner may use it. Set `PARAUTA_ACCESS_TOKEN` to a long random secret (for example the output of `openssl rand -hex 32`) in the server's environment. Outside demo mode, the token-backed endpoints (`/api/notebooks`, `/api/recent-issues`, `/api/repos/...` and `/api/auth/status`) then answer only requests that send `Authorization: Bearer <that secret>`; others get `401`. If the variable is unset, these endpoints answer `503` (fail closed) and the server logs a warning at startup. `/api/health`, `/api/mode` and the static files stay open, and demo mode (`PARAUTA_DEMO=1`) needs no access token because it holds no GitHub token. Keep the secret out of the repository and serve the instance over HTTPS, since the bearer token is sent on every request. This is a simple shared-secret guard; the planned GitHub App sign-in will replace it (see the [auth and user model design](docs/auth-and-user-model.md)).

</details>

<details>
<summary>Image comments API</summary>

Comments with images are posted with `POST /api/repos/:owner/:repo/issues/:number/comments/images`. The JSON body has an optional `body` (at most 60,000 characters), a `requestId` (8-64 letters, digits, `_` or `-`, generated by the client once per draft) and up to 10 `attachments` of `{ contentType, data (base64), alt }` (PNG, JPEG or GIF, 10 MB each). The whole request is limited to 20 MB. `POST .../issues/:number/reply-back` accepts the same `attachments` and `requestId` (the `body` is then optional).

GitHub's REST API has no documented image upload, so the server runs `gh issue comment --attach` using the signed-in `gh` token. This needs a `gh` version that supports `--attach` (tested with 2.108.0).

Retries never duplicate or silently truncate a comment. The comment carries a hidden marker with the `requestId` and a fingerprint of the draft; the server looks for it among the newest comments (at least the last 100, up to 200) before and after posting:
- Found with all images: returned as is (201 for the first post, 200 for a retry).
- Found with missing images (a partial upload): deleted, and the request fails with 502; the retry posts a complete comment.
- Found for a different draft (reused `requestId` with edited content): 409. Use a new `requestId`.
- Not found: 502. This can mean the upload failed or that the result couldn't be confirmed; the client keeps the draft and retries with the same `requestId`.

Known limit: completeness is judged by counting images in the comment. If someone removes an image from the posted comment on GitHub and the client then retries with the same `requestId`, the server treats the comment as incomplete, deletes it and posts it again.

The app's reply box posts plain typed comments through the comments endpoint (or the reply-back endpoint, which also reassigns the issue). When the reply includes a selected-text comment, drawing or pasted screenshot, it posts through this images API instead (or reply-back with the same `attachments`): each selected-text comment attaches a cropped, highlighted PNG of its selected area (at most 10 images in all; later comments post as text only, and comments can be removed in the preview), and a drawing or pasted screenshot attaches one PNG per screen size it was drawn at (a pasted screenshot is composited under the strokes and pins). If the server has no `gh`, the images endpoint answers `501` before posting anything and the app posts the reply as text only (a drawing or pasted screenshot needs `gh`, so it shows the error instead). A replayed `reply-back` request with the same `requestId` returns the existing comment and does not reassign the issue. Posting is unavailable in demo mode.

</details>

<details>
<summary>Sample deployment</summary>

The public sample instance runs in demo mode as a Cloudflare Worker with static assets (`wrangler.jsonc`, `worker/index.js`). The `Deploy sample instance` workflow runs after `CI` succeeds on a push to `main`, builds that exact commit, deploys it, checks `/api/health` and rolls back to the previous version if the check fails and opens an `agent-feedback` issue (the check is `.github/scripts/health-check.js`, unit-tested). Deploys run one at a time and never move the instance to an older commit than the last deployed one (recorded as a GitHub deployment in the `sample` environment). Runs queue while another deploy is running, and a queued run for a commit older than the deployed one is skipped, so the instance only moves forward; a superseded commit is therefore never deployed after a newer one. If recording a deployment fails, the order check compares against the previous recorded commit until the next success. To enable it in a fork, set the repository secrets `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` and the repository variable `SAMPLE_URL` (the public URL of the Worker); without them the workflow skips the deploy.

</details>

<details>
<summary>Release image</summary>

Every commit on `main` that passes CI is published as a container image to `ghcr.io/pablonete/parauta` by the `Publish release image` workflow (`Dockerfile`), tagged `sha-<full commit sha>` and `latest`. A self-hosted server pulls it on a schedule and restarts when the digest changes:

```sh
docker pull ghcr.io/pablonete/parauta:latest
docker run -d --init --name parauta -p 127.0.0.1:4173:4173 \
  -e GH_TOKEN=YOUR_GITHUB_TOKEN -e PARAUTA_ACCESS_TOKEN=YOUR_SECRET -e PARAUTA_ALLOWED_HOSTS=parauta.example.com \
  ghcr.io/pablonete/parauta:latest
```

The image listens on `0.0.0.0:4173` inside the container (`HOST`, `PORT`) and has a Docker health check on `/api/health`. Outside demo mode the server needs a GitHub token: set `GH_TOKEN` (or `GITHUB_TOKEN`) in the container environment, since the image has no `gh` CLI to sign in with. Posting images in comments runs `gh issue comment --attach`, so it also needs a derived image that installs `gh`; everything else works without it (replies with selected-text comments fall back to text without screenshots). To update, pull and recreate the container (`docker rm -f` then `docker run`); `docker restart` keeps running the old image. To roll back, run an earlier `sha-` tag. `latest` only ever moves forward to a newer commit. Set the package visibility to public in GitHub's package settings for anonymous pulls.

</details>

<details>
<summary>Self-hosting guide (scheduled updates and rollback)</summary>

The release workflow publishes every commit on `main` that passes CI to `ghcr.io/pablonete/parauta`, tagged `sha-<full commit sha>` and `latest`. The image is configured for a production server and includes a Docker health check.

On a Linux host with Docker Compose installed, clone this repository and create a private environment file from the template:

```sh
git clone https://github.com/pablonete/parauta.git /opt/parauta
cd /opt/parauta
cp deploy/self-hosted/.env.example deploy/self-hosted/.env
chmod 600 deploy/self-hosted/.env
```

Edit `deploy/self-hosted/.env` and set `GH_TOKEN` to a GitHub token, `PARAUTA_ACCESS_TOKEN` to a separate long random secret, and `PARAUTA_ALLOWED_HOSTS` to the hostname served by your HTTPS reverse proxy. Keep `.env` private; it is ignored by Git. The included Compose file binds the app to localhost so it can sit behind that proxy. Make sure the image package is public for anonymous pulls, or authenticate Docker to GitHub Container Registry.

Start the service and check it:

```sh
docker compose -f deploy/self-hosted/compose.yml up -d
curl --fail http://127.0.0.1:4173/api/health
```

Schedule `deploy/self-hosted/update.sh` with the host's scheduler. It pulls the latest verified image, recreates the container, and checks `/api/health` with retries. If the check fails, it restores the exact image that was running before the update and checks it again; the script exits unsuccessfully so the scheduler can report a failed update. Keep the checkout available at the same path for scheduled runs. Updates only move forward with the published `latest` tag; use a `sha-<full commit sha>` tag in `.env` when you need to pin a version.

The container uses `GH_TOKEN` (or `GITHUB_TOKEN`) because it has no `gh` CLI. Posting image attachments to comments additionally requires a derived image with `gh` installed; other features work with the published image, and replies with selected-text comments post as text without screenshots.

</details>

<details>
<summary>Verification, visual tests and review screenshots</summary>

Run the complete local verification suite:

```sh
npm run verify
```

Visual tests (`e2e/visual.spec.ts`) compare screenshots of key screens at the phone and tablet viewports, in portrait and landscape. Run them alone with `npm run test:visual`. Update baselines only intentionally with `npm run test:visual:update`, and explain why in the PR.

Reviewers capture phone and tablet screenshots of the changed screens with `REVIEW_PATHS=/,/some/path npm run review:screenshots` (demo mode, synthetic data). It rebuilds the app first and fails if a path doesn't return an OK response. Each run clears `review-screenshots/` and writes one PNG per path and viewport (phone and tablet, portrait and landscape).

</details>

<details>
<summary>AI provider (optional)</summary>

The server can call an OpenAI-compatible chat completions API for features such as AI summaries. It is disabled unless both `PARAUTA_AI_API_KEY` and `PARAUTA_AI_MODEL` are set in the server's environment. `PARAUTA_AI_BASE_URL` optionally overrides the default `https://api.openai.com/v1`. Requests time out after 60 seconds. Demo mode must never call the provider, even if these variables are set. See `server/ai-provider.js`.

</details>
