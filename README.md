# Parauta

Parauta is a notebook-style app built for tablets and phones.

## Factory status

The factory automatically refreshes this status and proposes README changes in a pull request.

<!-- factory-status:start -->
### In progress

- [#21 Show the factory's state in the README](https://github.com/pablonete/parauta/issues/21)

### Blocked, in backlog, or awaiting owner action

- [#19 Protect `main` with a ruleset](https://github.com/pablonete/parauta/issues/19) — Owner action — Todo.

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

## Verification

Run the complete local verification suite:

```sh
npm run verify
```
