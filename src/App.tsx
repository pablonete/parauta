import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { Button, Heading, Text } from '@primer/react'

export interface Notebook {
  id: string
  name: string
  description: string | null
  issueCount: number | null
}

type State =
  | { status: 'loading' }
  | { status: 'locked'; message: string }
  | { status: 'error'; message: string }
  | { status: 'ready'; notebooks: Notebook[] }

const ACCESS_TOKEN_KEY = 'parauta.accessToken'

function readStoredToken() {
  try {
    return localStorage.getItem(ACCESS_TOKEN_KEY)
  } catch {
    return null
  }
}

function storeToken(token: string) {
  try {
    localStorage.setItem(ACCESS_TOKEN_KEY, token)
  } catch {
    // Without storage the token only lasts for this page load.
  }
}

async function loadNotebooks(signal: AbortSignal): Promise<State> {
  const token = readStoredToken()
  const response = await fetch('/api/notebooks', {
    signal,
    headers: token ? { authorization: `Bearer ${token}` } : undefined,
  })
  if (response.status === 401 || response.status === 503) {
    return {
      status: 'locked',
      message:
        response.status === 503
          ? 'This server has no access token configured. Set PARAUTA_ACCESS_TOKEN on the server.'
          : token
            ? 'That access token was not accepted.'
            : 'Enter the access token of this Parauta server.',
    }
  }
  const isJson = response.headers.get('content-type')?.includes('application/json')
  if (!isJson) {
    throw new Error(
      'The Parauta server did not answer. When using "npm run dev", also run "npm run dev:server".',
    )
  }
  if (!response.ok) throw new Error(`Request failed (${response.status})`)
  return { status: 'ready', notebooks: (await response.json()) as Notebook[] }
}

function AccessTokenForm({ message, onSubmit }: { message: string; onSubmit: (token: string) => void }) {
  const [token, setToken] = useState('')
  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (token.trim()) onSubmit(token.trim())
  }
  return (
    <form className="notebook-status" onSubmit={submit}>
      <p role="alert">{message}</p>
      <label htmlFor="access-token">Access token</label>
      <div className="token-row">
        <input
          id="access-token"
          className="token-input"
          type="password"
          value={token}
          onChange={(event) => setToken(event.target.value)}
          autoComplete="off"
        />
        <Button type="submit" variant="primary">Unlock</Button>
      </div>
    </form>
  )
}

export default function App() {
  const [state, setState] = useState<State>({ status: 'loading' })
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    const controller = new AbortController()
    loadNotebooks(controller.signal)
      .then(setState)
      .catch((error: unknown) => {
        if (controller.signal.aborted) return
        setState({
          status: 'error',
          message:
            error instanceof SyntaxError
              ? 'The server sent an unexpected response.'
              : error instanceof Error
                ? error.message
                : 'Unknown error',
        })
      })
    return () => controller.abort()
  }, [attempt])

  const reload = useCallback(() => {
    setState({ status: 'loading' })
    setAttempt((value) => value + 1)
  }, [])

  return (
    <main className="app-shell">
      <header className="home-header">
        <Heading as="h1" className="home-title">Parauta</Heading>
        <Text as="p" className="home-subtitle">A notebook for every GitHub issue.</Text>
      </header>
      <section aria-labelledby="notebooks-heading" className="notebook-section">
        <Heading as="h2" id="notebooks-heading" className="notebook-heading">Notebooks</Heading>
        <div role="status" className="notebook-status">
          {state.status === 'loading' && 'Loading notebooks…'}
          {state.status === 'ready' && state.notebooks.length === 0 && 'No notebooks yet.'}
        </div>
        {state.status === 'locked' && (
          <AccessTokenForm
            message={state.message}
            onSubmit={(token) => {
              storeToken(token)
              reload()
            }}
          />
        )}
        {state.status === 'error' && (
          <div className="notebook-status">
            <p role="alert">Could not load notebooks: {state.message}</p>
            <Button onClick={reload}>Try again</Button>
          </div>
        )}
        {state.status === 'ready' && state.notebooks.length > 0 && (
          <ul className="notebook-list" role="list">
            {state.notebooks.map((notebook) => (
              <li key={notebook.id} className="notebook-card">
                <Heading as="h3" className="notebook-name">{notebook.name}</Heading>
                {notebook.description && (
                  <Text as="p" className="notebook-description">{notebook.description}</Text>
                )}
                {notebook.issueCount !== null && (
                  <Text as="p" className="notebook-meta">
                    {notebook.issueCount} {notebook.issueCount === 1 ? 'page' : 'pages'}
                  </Text>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>
    </main>
  )
}
