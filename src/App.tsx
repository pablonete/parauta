import { useEffect, useState } from 'react'

type Notebook = {
  id: string
  name: string
  description: string | null
  issueCount: number
  url?: string
}

export default function App() {
  const [notebooks, setNotebooks] = useState<Notebook[]>([])
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let active = true

    fetch('/api/notebooks')
      .then(async (response) => {
        if (!response.ok) {
          throw new Error(`Could not load notebooks (HTTP ${response.status}).`)
        }
        return (await response.json()) as Notebook[]
      })
      .then((items) => {
        if (active) setNotebooks(items)
      })
      .catch((cause: unknown) => {
        if (active) {
          setError(cause instanceof Error ? cause.message : 'Could not load notebooks.')
        }
      })

    return () => {
      active = false
    }
  }, [])

  return (
    <main className="app-shell">
      <section className="notebook-page" aria-labelledby="page-title">
        <header className="page-header">
          <h1 id="page-title">Parauta</h1>
          <p>Your repositories, as notebooks.</p>
        </header>
        <section aria-labelledby="notebooks-title">
          <h2 id="notebooks-title">Notebooks</h2>
          {error ? (
            <p role="alert">{error}</p>
          ) : notebooks.length === 0 ? (
            <p role="status">Loading notebooks…</p>
          ) : (
            <ul className="notebook-list">
              {notebooks.map((notebook) => (
                <li className="notebook-card" key={notebook.id}>
                  <h3>
                    {notebook.url ? (
                      <a href={notebook.url}>{notebook.name}</a>
                    ) : (
                      notebook.name
                    )}
                  </h3>
                  {notebook.description && <p>{notebook.description}</p>}
                  <p className="notebook-count">
                    {notebook.issueCount} {notebook.issueCount === 1 ? 'issue' : 'issues'}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </section>
      </section>
    </main>
  )
}
