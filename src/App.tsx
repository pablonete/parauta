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

const STORAGE_NAME = 'parauta.access'

// Kept in memory too, so a browser that blocks storage still works until reload.
let memoryToken: string | null = null

function readStoredToken() {
  try {
    return localStorage.getItem(STORAGE_NAME) ?? memoryToken
  } catch {
    return memoryToken
  }
}

function storeToken(token: string | null) {
  memoryToken = token
  try {
    if (token) localStorage.setItem(STORAGE_NAME, token)
    else localStorage.removeItem(STORAGE_NAME)
  } catch {
    // Storage is blocked: the in-memory copy is used instead.
  }
}

async function errorMessage(response: Response) {
  try {
    const body = (await response.json()) as { error?: unknown }
    if (typeof body.error === 'string') return body.error
  } catch {
    // Falls back to the status below.
  }
  return `Request failed (${response.status})`
}

async function loadNotebooks(signal: AbortSignal): Promise<State> {
  const token = readStoredToken()
  const response = await fetch('/api/notebooks', {
    signal,
    headers: token ? { authorization: `Bearer ${token}` } : undefined,
  })
  const isJson = response.headers.get('content-type')?.includes('application/json')
  if (!isJson) {
    throw new Error(
      'The Parauta server did not answer. When using "npm run dev", also run "npm run dev:server".',
    )
  }
  if (response.status === 401) {
    return {
      status: 'locked',
      message: token
        ? 'That access token was not accepted.'
        : 'Enter the access token of this Parauta server.',
    }
  }
  if (response.status === 429) {
    throw new Error('GitHub rate limit reached. Try again in a few minutes.')
  }
  if (!response.ok) throw new Error(await errorMessage(response))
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
        {state.status !== 'locked' && readStoredToken() && (
          <Button
            onClick={() => {
              storeToken(null)
              reload()
            }}
          >
            Forget access token
          </Button>
        )}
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
