import { render, screen } from '@testing-library/react'
import { ThemeProvider } from '@primer/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import App from './App'

function renderApp() {
  render(
    <ThemeProvider colorMode="light">
      <App />
    </ThemeProvider>,
  )
}

function mockFetch(response: Partial<Response>) {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(response))
}

describe('App', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('lists notebooks from the API', async () => {
    mockFetch({
      ok: true,
      json: async () => [
        { id: 'demo/a', name: 'Alpha', description: 'First one.', issueCount: 2 },
        { id: 'demo/b', name: 'Beta', description: null, issueCount: 1 },
      ],
    })
    renderApp()

    expect(screen.getByRole('heading', { name: 'Parauta' })).toBeInTheDocument()
    expect(await screen.findByRole('heading', { name: 'Alpha' })).toBeInTheDocument()
    expect(screen.getByText('First one.')).toBeInTheDocument()
    expect(screen.getByText('2 pages')).toBeInTheDocument()
    expect(screen.getByText('1 page')).toBeInTheDocument()
  })

  it('shows an empty state', async () => {
    mockFetch({ ok: true, json: async () => [] })
    renderApp()
    expect(await screen.findByText('No notebooks yet.')).toBeInTheDocument()
  })

  it('shows an error when loading fails', async () => {
    mockFetch({ ok: false, status: 501 })
    renderApp()
    expect(await screen.findByRole('alert')).toHaveTextContent('Request failed (501)')
  })
})
