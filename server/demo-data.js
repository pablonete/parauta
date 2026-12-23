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
        body: 'Move the seedlings outside once the nights stay above 10 °C.',
        comments: [
          { id: 1, author: 'demo-gardener', body: 'Seedlings look strong this week.' },
          { id: 2, author: 'demo-neighbour', body: 'I can lend you some bamboo stakes.' },
        ],
      },
      {
        number: 2,
        title: 'Fix the watering schedule',
        state: 'closed',
        body: 'Water in the early morning, twice a week.',
        comments: [],
      },
    ],
  },
  {
    id: 'demo/trip-planner',
    name: 'Trip planner',
    description: 'Ideas for a long weekend by the sea.',
    issues: [
      {
        number: 1,
        title: 'Sketch the coastal route',
        state: 'open',
        body: 'Draw the route and mark viewpoints along the way.',
        comments: [{ id: 1, author: 'demo-traveller', body: 'Added two beaches to visit.' }],
      },
    ],
  },
]

export function listNotebooks() {
  return demoNotebooks.map(({ id, name, description, issues }) => ({
    id,
    name,
    description,
    issueCount: issues.length,
  }))
}

export function findNotebook(id) {
  return demoNotebooks.find((notebook) => notebook.id === id)
}
