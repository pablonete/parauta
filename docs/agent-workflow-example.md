# Example agent workflow

This diagram illustrates a typical issue-to-deployment path in Parauta. It is a visual aid, not a policy document: [`AGENTS.md`](../AGENTS.md) is authoritative, and not every issue follows exactly the same path.

```mermaid
flowchart TD
    A[Issue in Todo, unassigned, with no open blockers] --> B[Agent opens a draft PR: Fixes #issue]
    B --> C[Issue becomes In progress]
    C --> D[Implement a thin, end-to-end slice]
    D --> E[Run the relevant checks]
    E --> F{Checks pass?}
    F -- No --> D
    F -- Yes --> G[Mark the PR ready for review]
    G --> H[Issue becomes In review]
    H --> I[Independent agent reviews the change]
    I --> J{Review ready and required checks pass?}
    J -- No: changes requested --> D
    J -- Yes --> K[Coordinator merges]
    K --> L[Deploy in merge order]
    L --> M{Health check passes?}
    M -- Yes --> N[Change is live]
    M -- No --> O[Deployment rolls back]

    P[Issue is blocked] --> Q[Keep it in Backlog; do not start]
    Q --> R[Last blocking issue closes]
    R --> S[Move it to Todo if otherwise ready]
    S --> A
```

The flow assumes an unassigned issue that is ready to be picked up. Assigned issues, epics, and issues with unresolved dependencies are not picked up by an agent. See [`AGENTS.md`](../AGENTS.md) for readiness, review, verification, and deployment requirements.
