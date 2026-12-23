import { useEffect, useState } from 'react'
import { Heading, Text } from '@primer/react'

export interface Notebook {
  id: string
  name: string
  description: string | null
  issueCount: number
}

type State =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready'; notebooks: Notebook[] }

export default function App() {
  const [state, setState] = useState<State>({ status: 'loading' })

  useEffect(() => {
    const controller = new AbortController()
    fetch('/api/notebooks', { signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) throw new Error(`Request failed (${response.status})`)
        return (await response.json()) as Notebook[]
      })
      .then((notebooks) => setState({ status: 'ready', notebooks }))
      .catch((error: unknown) => {
        if (controller.signal.aborted) return
        setState({
          status: 'error',
          message: error instanceof Error ? error.message : 'Unknown error',
        })
      })
    return () => controller.abort()
  }, [])

  return (
    <main className="app-shell">
      <header className="home-header">
        <Heading as="h1" className="home-title">Parauta</Heading>
        <Text as="p" className="home-subtitle">A notebook for every GitHub issue.</Text>
      </header>
      <section aria-label="Notebooks" className="notebook-section">
        <Heading as="h2" className="notebook-heading">Notebooks</Heading>
        {state.status === 'loading' && (
          <div role="status" className="notebook-status">
            Loading notebooks…
          </div>
        )}
        {state.status === 'error' && (
          <p role="alert" className="notebook-status">
            Could not load notebooks: {state.message}
          </p>
        )}
        {state.status === 'ready' && state.notebooks.length === 0 && (
          <p className="notebook-status">No notebooks yet.</p>
        )}
        {state.status === 'ready' && state.notebooks.length > 0 && (
          <ul className="notebook-list">
            {state.notebooks.map((notebook) => (
              <li key={notebook.id} className="notebook-card">
                <Heading as="h3" className="notebook-name">{notebook.name}</Heading>
                {notebook.description && (
                  <Text as="p" className="notebook-description">{notebook.description}</Text>
                )}
                <Text as="p" className="notebook-meta">
                  {notebook.issueCount} {notebook.issueCount === 1 ? 'page' : 'pages'}
                </Text>
              </li>
            ))}
          </ul>
        )}
      </section>
    </main>
  )
}
