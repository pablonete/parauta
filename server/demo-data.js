// Synthetic data served in demo mode. Everything here is fictional.
export const demoNotebooks = [
  {
    id: 'demo/garden-journal',
    name: 'Garden journal',
    description: 'Notes about a small vegetable garden.',
    issues: [
      {
        number: 1,
        title: 'Plant the tomatoes',
        state: 'open',
        labels: [{ name: 'planting', color: '2da44e' }],
        assignee: { login: 'demo-gardener', avatarUrl: null },
        updatedAt: '2026-05-02T09:00:00Z',
        body: 'Move the seedlings outside once the nights stay above 10 °C.',
        comments: [
          { id: 1, author: 'demo-gardener', body: 'Seedlings look strong this week.', createdAt: '2026-05-02T10:00:00Z' },
          { id: 2, author: 'demo-neighbour', body: 'I can lend you some bamboo stakes.', createdAt: '2026-05-03T11:30:00Z' },
        ],
      },
      {
        number: 3,
        title: 'Order compost for the beds',
        state: 'open',
        labels: [
          { name: 'shopping', color: 'bf8700' },
          { name: 'spring', color: '8250df' },
        ],
        assignee: null,
        updatedAt: '2026-05-04T09:00:00Z',
        body: 'Two bags should cover the raised beds.',
        comments: [],
      },
      {
        number: 2,
        title: 'Fix the watering schedule',
        state: 'closed',
        labels: [],
        assignee: null,
        updatedAt: '2026-04-20T09:00:00Z',
        body: 'Water in the early morning, twice a week.',
        comments: [],
      },
    ],
  },
  {
    id: 'demo/trip-planner',
    name: 'Trip planner',
    description: 'Ideas for a long weekend by the sea.',
    topics: ['parauta-plugin-diagram'],
    issues: [
      {
        number: 1,
        title: 'Sketch the coastal route',
        state: 'open',
        labels: [{ name: 'route', color: '0969da' }],
        assignee: { login: 'demo-traveller', avatarUrl: null },
        updatedAt: '2026-05-01T09:00:00Z',
        body: 'Draw the route and mark viewpoints along the way.\n\n```mermaid\nflowchart LR\n  Start[Harbour] --> Beach[First beach]\n  Beach --> Viewpoint[Cliff viewpoint]\n  Viewpoint --> Stay[Seaside inn]\n```',
        comments: [{ id: 1, author: 'demo-traveller', body: 'Added two beaches to visit.', createdAt: '2026-05-01T10:00:00Z' }],
      },
    ],
  },
]

export function listNotebooks() {
  return demoNotebooks.map(({ id, name, description, topics = [], issues }) => ({
    id,
    name,
    description,
    topics,
    issueCount: issues.length,
  }))
}

// More than the home page shows: it drops hidden notebooks before cutting the list.
export const RECENT_ISSUES_LIMIT = 30

// The most recently updated open issues across all notebooks.
export function listRecentIssues() {
  return demoNotebooks
    .flatMap((notebook) =>
      notebook.issues
        .filter((issue) => issue.state === 'open')
        .map((issue) => ({
          notebookId: notebook.id,
          notebookName: notebook.name,
          number: issue.number,
          title: issue.title,
          updatedAt: issue.updatedAt,
        })),
    )
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    .slice(0, RECENT_ISSUES_LIMIT)
}

export function findNotebook(id) {
  return demoNotebooks.find((notebook) => notebook.id === id)
}

// Resolves a demo `/api/notebooks/...` path (already split into decoded
// segments) to a status and JSON body. Shared by the Node server and the Worker.
export function resolveDemoNotebookRequest(segments) {
  if (segments.length === 0) return { status: 200, body: listNotebooks() }
  const notebook = findNotebook(`${segments[0]}/${segments[1]}`)
  if (!notebook) return { status: 404, body: { error: 'Notebook not found' } }
  const rest = segments.slice(2)
  if (rest.length === 0) {
    return {
      status: 200,
      body: { ...notebook, issues: notebook.issues.map(({ comments: _comments, ...issue }) => issue) },
    }
  }
  if (rest[0] === 'issues' && rest.length === 1) {
    return {
      status: 200,
      body: notebook.issues.map(({ comments: _comments, ...issue }) => issue),
    }
  }
  if (rest[0] === 'issues' && rest.length === 2) {
    const issue = notebook.issues.find((item) => String(item.number) === rest[1])
    if (issue) return { status: 200, body: issue }
  }
  if (rest[0] === 'issues' && rest.length === 3 && rest[2] === 'comments') {
    const issue = notebook.issues.find((item) => String(item.number) === rest[1])
    if (issue) return { status: 200, body: issue.comments }
  }
  return { status: 404, body: { error: 'Not found' } }
}
