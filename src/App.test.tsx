import { render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import App from './App'

describe('App', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('lists notebooks returned by the API', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify([
            {
              id: 'demo/garden-journal',
              name: 'Garden journal',
              description: 'Notes about a small vegetable garden.',
              issueCount: 2,
            },
          ]),
          { status: 200, headers: { 'content-type': 'application/json' } },
        ),
      ),
    )

    render(<App />)
    expect(screen.getByRole('heading', { name: 'Parauta' })).toBeInTheDocument()
    expect(await screen.findByRole('heading', { name: 'Garden journal' })).toBeInTheDocument()
    expect(screen.getByText('2 issues')).toBeInTheDocument()
  })

  it('shows API errors instead of a success-shaped empty state', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('', { status: 503 })))

    render(<App />)
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Could not load notebooks (HTTP 503).',
    )
  })
})
