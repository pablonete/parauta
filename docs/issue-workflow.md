# Issue workflow

## Approval status

| Status | Assigned to | Meaning | What an agent does |
|---|---|---|---|
| Backlog | nobody | Not approved: a request or proposal | Analyze it, post a proposal comment, assign it to the owner. Never open a PR. |
| Backlog | owner | Waiting for owner feedback | Nothing. |
| Todo | nobody, no open blockers | Approved and ready | Implement it in one PR. |
| Todo | nobody, open blockers | Approved, waiting | Nothing until unblocked. |
| Todo / Backlog | someone else | That person's manual work | Nothing. |
| In progress / In review | - | Being worked on | Only the agent working on it. |
| Has sub-issues | - | Epic or design | Never implement it directly. |
| Done / Not planned / Duplicate | - | Closed | Nothing. |

`Backlog` means "not approved." `Todo` means "approved." Only a person with triage access or higher, normally the owner or a maintainer, may move an issue from `Backlog` to `Todo`. GitHub enforces this permission; agents must never change issue status for approval, even when they act with the owner's token. An agent may move an issue back from `Todo` to `Backlog` when implementation is larger or less certain than expected.

Every new issue starts in `Backlog`, whoever opens it: an outside contributor, an agent, or the owner. The exception is an issue that the owner creates directly in `Todo`.

## Issue types

Issue types classify work but do not authorize it.

| Type | Use |
|---|---|
| Bug | Something does not work as it should. |
| Task | Specific work, including process, `AGENTS.md`, and CI changes. |
| Feature | New functionality. |

## Request flow

1. An agent picks an unassigned `Backlog` issue only for research and proposal work. Approved implementation in `Todo` takes priority; requests are asynchronous and have no deadline.
2. The agent researches the code, related issues, and relevant external references, then posts a proposal comment containing:
   - the goal and the agent's understanding;
   - options with tradeoffs;
   - a recommendation;
   - questions for the owner;
   - proposed child issues, with type, dependencies, and size.
3. The agent assigns the issue to the repository owner and stops.
4. The owner replies in natural language and unassigns themselves. There is no formal approval phrase or label.
5. The agent reads the feedback:
   - **More discussion:** revise the proposal and assign the owner again.
   - **Clear decision to split:** create the child issues as sub-issues in `Backlog`, then assign the request to the owner so they can move approved children to `Todo`. The request stays open as design.
   - **Ambiguous:** ask for clarification. Do not assume.
6. The owner approves the request itself or its child issues by moving them to `Todo`.

## Owner notifications

Automations notify the repository owner when they assign an issue to the owner and when the last blocker closes for an issue assigned to the owner. The notifications use `github-actions[bot]` so assignments made with the owner's token still receive a notification. Automations must not change `Backlog` or `Todo` status in response to a blocker.
