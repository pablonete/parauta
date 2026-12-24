import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { ThemeProvider } from '@primer/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import App from './App'

const exportedImages = vi.hoisted(() => ({ current: ['aW1hZ2Ux'], selection: 'c2VsZWN0aW9u' }))
vi.mock('./drawing-export', async (importActual) => ({
  ...(await importActual<typeof import('./drawing-export')>()),
  exportDrawingPng: vi.fn(async () => exportedImages.current),
  exportTextSelectionPng: vi.fn(async () => exportedImages.selection),
}))

function renderApp() {
  render(
    <ThemeProvider colorMode="light">
      <App />
    </ThemeProvider>,
  )
}

function mockFetch(response: Partial<Response> & { json?: () => Promise<unknown> }) {
  const headers = new Headers({ 'content-type': 'application/json' })
  const fetchMock = vi.fn().mockResolvedValue({ headers, ...response })
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

describe('App', () => {
  afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
    localStorage.clear()
  })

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

  it('lists the recently updated issues', async () => {
    const fetchMock = vi.fn(async (url: string) => ({
      ok: true,
      headers: new Headers({ 'content-type': 'application/json' }),
      json: async () =>
        url === '/api/recent-issues'
          ? [
              {
                notebookId: 'demo/a',
                notebookName: 'Alpha',
                number: 7,
                title: 'Water the plants',
                updatedAt: '2026-03-12T09:00:00Z',
              },
            ]
          : [],
    }))
    vi.stubGlobal('fetch', fetchMock)
    renderApp()
    expect(await screen.findByRole('heading', { name: 'Water the plants' })).toBeInTheDocument()
    expect(screen.getByText(/Alpha #7/)).toBeInTheDocument()
  })

  it('leaves hidden notebooks out of the recently updated issues', async () => {
    localStorage.setItem('parauta.hidden', JSON.stringify(['Demo/Hidden']))
    const issue = (notebookId: string, number: number) => ({
      notebookId,
      notebookName: notebookId,
      number,
      title: `Issue ${number}`,
      updatedAt: '2026-03-12T09:00:00Z',
    })
    const recentIssues = [
      issue('demo/hidden', 1),
      ...[2, 3, 4, 5, 6, 7].map((n) => issue('demo/a', n)),
    ]
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => ({
        ok: true,
        headers: new Headers({ 'content-type': 'application/json' }),
        json: async () => (url === '/api/recent-issues' ? recentIssues : []),
      })),
    )
    renderApp()
    expect(await screen.findByRole('heading', { name: 'Issue 6' })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Issue 1' })).not.toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Issue 7' })).not.toBeInTheDocument()
  })

  it('still shows notebooks when recent issues fail to load', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) =>
        url === '/api/recent-issues'
          ? Promise.reject(new Error('boom'))
          : {
              ok: true,
              headers: new Headers({ 'content-type': 'application/json' }),
              json: async () => [{ id: 'o/a', name: 'Alpha', description: null, issueCount: null }],
            },
      ),
    )
    renderApp()
    expect(await screen.findByRole('heading', { name: 'Alpha' })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Recently updated' })).not.toBeInTheDocument()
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
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument()
  })

  it('asks for the access token and sends it as a bearer token', async () => {
    const fetchMock = mockFetch({ ok: false, status: 401 })
    renderApp()
    await userEvent.type(await screen.findByLabelText('Access token'), 'secret')
    fetchMock.mockResolvedValue({
      ok: true,
      status: 200,
      headers: new Headers({ 'content-type': 'application/json' }),
      json: async () => [{ id: 'o/a', name: 'Alpha', description: null, issueCount: null }],
    })
    await userEvent.click(screen.getByRole('button', { name: 'Unlock' }))

    expect(await screen.findByRole('heading', { name: 'Alpha' })).toBeInTheDocument()
    expect(fetchMock).toHaveBeenLastCalledWith(
      '/api/notebooks',
      expect.objectContaining({ headers: { authorization: 'Bearer secret' } }),
    )
  })

  it('explains a non-JSON answer', async () => {
    mockFetch({ ok: true, status: 200, headers: new Headers({ 'content-type': 'text/html' }) as Headers })
    renderApp()
    expect(await screen.findByRole('alert')).toHaveTextContent('npm run dev:server')
  })

  it('shows the server message for GitHub token failures instead of the token form', async () => {
    mockFetch({
      ok: false,
      status: 502,
      json: async () => ({ error: 'Run "gh auth login" on the server.', code: 'github_auth' }),
    })
    renderApp()
    expect(await screen.findByRole('alert')).toHaveTextContent('Run "gh auth login"')
    expect(screen.queryByLabelText('Access token')).not.toBeInTheDocument()
  })

  it('does not ask for a token on 503 and can forget a stored token', async () => {
    localStorage.setItem('parauta.access', 'old')
    const fetchMock = mockFetch({
      ok: false,
      status: 503,
      json: async () => ({ error: 'Access token not configured. Set PARAUTA_ACCESS_TOKEN.' }),
    })
    renderApp()
    expect(await screen.findByRole('alert')).toHaveTextContent('PARAUTA_ACCESS_TOKEN')
    expect(screen.queryByLabelText('Access token')).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Forget access token' }))
    expect(localStorage.getItem('parauta.access')).toBeNull()
    expect(fetchMock).toHaveBeenCalledTimes(4)
  })

  it('explains rate limits', async () => {
    mockFetch({ ok: false, status: 429, json: async () => ({}) })
    renderApp()
    expect(await screen.findByRole('alert')).toHaveTextContent('rate limit')
  })

  it('opens a notebook and shows its open issues as pages, newest first', async () => {
    const jsonHeaders = new Headers({ 'content-type': 'application/json' })
    const answers: Record<string, unknown> = {
      '/api/recent-issues': [],
      '/api/notebooks': [{ id: 'demo/a', name: 'Alpha', description: null, issueCount: 3 }],
      '/api/notebooks/demo/a/issues': [
        { number: 1, title: 'Older', state: 'open', labels: [], assignee: null, updatedAt: '2026-01-01T00:00:00Z' },
        {
          number: 2,
          title: 'Newer',
          state: 'open',
          labels: [{ name: 'bug', color: 'd73a4a' }],
          assignee: { login: 'sam', avatarUrl: null },
          updatedAt: '2026-02-01T00:00:00Z',
        },
        { number: 3, title: 'Done', state: 'closed', labels: [], assignee: null, updatedAt: '2026-03-01T00:00:00Z' },
      ],
      '/api/notebooks/demo/a/issues/2/comments': [
        { id: 21, author: 'sam', body: 'I started on this page.', createdAt: '2026-02-02T00:00:00Z' },
      ],
    }
    const fetchMock = vi.fn(async (url: string) => ({
      ok: true,
      headers: jsonHeaders,
      json: async () => answers[url],
    }))
    vi.stubGlobal('fetch', fetchMock)
    renderApp()
    await userEvent.click(await screen.findByRole('button', { name: 'Alpha' }))

    const titles = (await screen.findAllByRole('heading', { level: 3 })).map((item) => item.textContent)
    expect(titles).toEqual(['Newer', 'Older'])
    expect(fetchMock).toHaveBeenCalledWith('/api/notebooks/demo/a/issues', expect.anything())
    expect(screen.getByText('#2')).toBeInTheDocument()
    expect(screen.getByText('bug')).toBeInTheDocument()
    expect(screen.getByText('sam')).toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: 'Newer' }))
    await screen.findByText('History (1 comment)')
    const historySummary = screen.getByText('History (1 comment)')
    await userEvent.click(historySummary)
    await userEvent.click(screen.getByRole('button', { name: /sam/ }))
    expect(screen.getByText('I started on this page.')).toBeInTheDocument()
    expect(screen.getByText('Comment by sam')).toBeInTheDocument()
    expect(historySummary.closest('details')).not.toHaveAttribute('open')
    expect(historySummary).toHaveFocus()
    await userEvent.click(historySummary)
    await userEvent.click(screen.getByRole('button', { name: 'Description' }))
    expect(screen.getByText('No description.')).toBeInTheDocument()
    expect(historySummary.closest('details')).not.toHaveAttribute('open')

    const reply = screen.getByRole('textbox', { name: 'Reply' })
    expect(screen.queryByText(/Feedback in this reply/)).not.toBeInTheDocument()
    await userEvent.type(reply, 'Thanks')
    expect(reply).toHaveValue('Thanks')
    expect(screen.getByText('Feedback in this reply: 1 text comment')).toBeInTheDocument()
    const handle = screen.getByRole('separator', { name: 'Resize reply input' })
    expect(handle).toHaveAttribute('aria-valuenow', '96')
    handle.focus()
    await userEvent.keyboard('{ArrowUp}')
    expect(handle).toHaveAttribute('aria-valuenow', '120')
    for (let i = 0; i < 40; i++) await userEvent.keyboard('{ArrowUp}')
    const tall = Number(handle.getAttribute('aria-valuenow'))
    expect(tall + 28).toBeLessThanOrEqual(window.innerHeight / 2)
    const originalHeight = window.innerHeight
    window.innerHeight = 390
    window.dispatchEvent(new Event('resize'))
    await waitFor(() => expect(Number(handle.getAttribute('aria-valuenow')) + 28).toBeLessThanOrEqual(195))
    window.innerHeight = originalHeight
    window.dispatchEvent(new Event('resize'))

    await userEvent.click(screen.getByRole('button', { name: '← Pages' }))
    await userEvent.click(screen.getByRole('button', { name: '← Notebooks' }))
    expect(await screen.findByRole('heading', { name: 'Notebooks' })).toBeInTheDocument()
  })

  it('attaches at most 10 screenshots, lets comments be removed, and posts text only when images are unavailable', async () => {
    const jsonHeaders = new Headers({ 'content-type': 'application/json' })
    const posted: { url: string; payload: { body: string; attachments?: { alt: string }[] } }[] = []
    vi.stubGlobal('fetch', vi.fn(async (url: string, options?: RequestInit) => {
      if (options?.method === 'POST') {
        posted.push({ url, payload: JSON.parse(String(options.body)) })
        return url.endsWith('/comments/images')
          ? { ok: false, status: 501, headers: jsonHeaders, json: async () => ({ error: 'no gh' }) }
          : { ok: true, status: 201, headers: jsonHeaders, json: async () => ({}) }
      }
      const data: Record<string, unknown> = {
        '/api/notebooks': [{ id: 'demo/a', name: 'Alpha', description: null, issueCount: 1 }],
        '/api/notebooks/demo/a/issues': [
          { number: 2, title: 'Newer', state: 'open', body: 'Selected page text.', labels: [], assignee: null, updatedAt: '2026-02-01T00:00:00Z' },
        ],
        '/api/notebooks/demo/a/issues/2/comments': [],
      }
      return { ok: true, status: 200, headers: jsonHeaders, json: async () => data[url] ?? { assignee: null } }
    }))
    renderApp()
    await userEvent.click(await screen.findByRole('button', { name: 'Alpha' }))
    await userEvent.click(await screen.findByRole('button', { name: 'Newer' }))
    const pageBody = screen.getByText('Selected page text.').closest('.page-body')!
    Range.prototype.getBoundingClientRect = () => ({ left: 12, right: 100, top: 20, bottom: 40 }) as DOMRect
    for (let count = 1; count <= 11; count++) {
      const range = document.createRange()
      range.selectNodeContents(pageBody.firstChild!)
      const selection = window.getSelection()!
      selection.removeAllRanges()
      selection.addRange(range)
      await act(async () => { document.dispatchEvent(new Event('selectionchange')) })
      await userEvent.click(screen.getByRole('button', { name: 'Comment on selected text' }))
      const popup = screen.getByRole('dialog', { name: 'Comment on selected text' })
      await userEvent.type(within(popup).getByRole('textbox', { name: 'Comment' }), `Note ${count}`)
      await userEvent.click(within(popup).getByRole('button', { name: 'Add comment' }))
      await screen.findByText(`Feedback in this reply: ${count} text comment${count === 1 ? '' : 's'}`)
    }
    await userEvent.click(screen.getByRole('button', { name: 'Preview reply' }))
    const preview = screen.getByRole('dialog', { name: 'Preview reply' })
    expect(within(preview).getByText(/Only the first 10 comments get a screenshot/)).toBeInTheDocument()
    await userEvent.click(within(preview).getByRole('button', { name: 'Post reply' }))
    await waitFor(() => expect(posted).toHaveLength(2))
    expect(posted[0].url).toBe('/api/repos/demo/a/issues/2/comments/images')
    expect(posted[0].payload.attachments).toHaveLength(10)
    expect(posted[0].payload.body).toContain('**Comment 11**')
    expect(posted[1].url).toBe('/api/repos/demo/a/issues/2/comments')
    expect(posted[1].payload.attachments).toBeUndefined()
    expect(posted[1].payload.body).toBe(posted[0].payload.body)
  })

  it('removes a text comment from the reply preview', async () => {
    const jsonHeaders = new Headers({ 'content-type': 'application/json' })
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      const data: Record<string, unknown> = {
        '/api/notebooks': [{ id: 'demo/a', name: 'Alpha', description: null, issueCount: 1 }],
        '/api/notebooks/demo/a/issues': [
          { number: 2, title: 'Newer', state: 'open', body: 'Selected page text.', labels: [], assignee: null, updatedAt: '2026-02-01T00:00:00Z' },
        ],
        '/api/notebooks/demo/a/issues/2/comments': [],
      }
      return { ok: true, status: 200, headers: jsonHeaders, json: async () => data[url] ?? { assignee: null } }
    }))
    renderApp()
    await userEvent.click(await screen.findByRole('button', { name: 'Alpha' }))
    await userEvent.click(await screen.findByRole('button', { name: 'Newer' }))
    const pageBody = screen.getByText('Selected page text.').closest('.page-body')!
    Range.prototype.getBoundingClientRect = () => ({ left: 12, right: 100, top: 20, bottom: 40 }) as DOMRect
    const range = document.createRange()
    range.selectNodeContents(pageBody.firstChild!)
    window.getSelection()!.removeAllRanges()
    window.getSelection()!.addRange(range)
    await act(async () => { document.dispatchEvent(new Event('selectionchange')) })
    await userEvent.click(screen.getByRole('button', { name: 'Comment on selected text' }))
    const popup = screen.getByRole('dialog', { name: 'Comment on selected text' })
    await userEvent.type(within(popup).getByRole('textbox', { name: 'Comment' }), 'Remove me')
    await userEvent.click(within(popup).getByRole('button', { name: 'Add comment' }))
    await userEvent.click(await screen.findByRole('button', { name: 'Preview reply' }))
    const preview = screen.getByRole('dialog', { name: 'Preview reply' })
    await userEvent.click(within(preview).getByRole('button', { name: 'Remove comment 1' }))
    expect(within(preview).queryByText('Remove me')).not.toBeInTheDocument()
  })

  it('adds a comment on selected page text to the reply, quoting the selected text', async () => {
    const jsonHeaders = new Headers({ 'content-type': 'application/json' })
    const posted: { url: string; payload: { body: string; attachments?: { data: string; alt: string }[] } }[] = []
    vi.stubGlobal('fetch', vi.fn(async (url: string, options?: RequestInit) => {
      if (options?.method === 'POST') {
        posted.push({ url, payload: JSON.parse(String(options.body)) })
        return { ok: true, status: 201, headers: jsonHeaders, json: async () => ({}) }
      }
      const data: Record<string, unknown> = {
        '/api/notebooks': [{ id: 'demo/a', name: 'Alpha', description: null, issueCount: 1 }],
        '/api/notebooks/demo/a/issues': [
          { number: 2, title: 'Newer', state: 'open', body: 'Selected page text.', labels: [], assignee: null, updatedAt: '2026-02-01T00:00:00Z' },
        ],
        '/api/notebooks/demo/a/issues/2/comments': [],
      }
      return {
        ok: true,
        status: 200,
        headers: jsonHeaders,
        json: async () => data[url] ?? { assignee: null },
      }
    }))
    renderApp()
    await userEvent.click(await screen.findByRole('button', { name: 'Alpha' }))
    await userEvent.click(await screen.findByRole('button', { name: 'Newer' }))

    const pageBody = screen.getByText('Selected page text.').closest('.page-body')
    expect(pageBody).not.toBeNull()
    const range = document.createRange()
    range.selectNodeContents(pageBody!.firstChild!)
    Range.prototype.getBoundingClientRect = () =>
      ({ left: 12, right: 100, top: 20, bottom: 40 }) as DOMRect
    const selection = window.getSelection()!
    selection.removeAllRanges()
    selection.addRange(range)
    await act(async () => { document.dispatchEvent(new Event('selectionchange')) })

    await userEvent.click(screen.getByRole('button', { name: 'Comment on selected text' }))
    const popup = screen.getByRole('dialog', { name: 'Comment on selected text' })
    expect(within(popup).getByText('Selected page text.')).toBeInTheDocument()
    await userEvent.type(within(popup).getByRole('textbox', { name: 'Comment' }), 'Clarify this sentence.')
    await userEvent.click(within(popup).getByRole('button', { name: 'Add comment' }))

    expect(screen.getByText('Feedback in this reply: 1 text comment')).toBeInTheDocument()
    await userEvent.type(screen.getByRole('textbox', { name: 'Reply' }), 'General reply.')
    expect(screen.getByText('Feedback in this reply: 2 text comments')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Preview reply' }))
    const preview = screen.getByRole('dialog', { name: 'Preview reply' })
    expect(within(preview).getByText('General reply.')).toBeInTheDocument()
    expect(within(preview).getByRole('heading', { name: 'Text comment' })).toBeInTheDocument()
    expect(within(preview).getByText('Clarify this sentence.')).toBeInTheDocument()
    expect(within(preview).getByText('Selected page text.')).toBeInTheDocument()
    await userEvent.click(within(preview).getByRole('button', { name: 'Post reply' }))
    await waitFor(() =>
      expect(posted).toHaveLength(1),
    )
    expect(posted[0].url).toBe('/api/repos/demo/a/issues/2/comments/images')
    expect(posted[0].payload.body).toBe('General reply.\n\n**Comment 1**\n\n> Selected page text.\n\nClarify this sentence.')
    expect(posted[0].payload.attachments).toEqual([{
      data: exportedImages.selection,
      contentType: 'image/png',
      alt: 'Screenshot for in-place comment 1',
    }])
  })

  it('attaches the drawing and reuses the request id only for an unchanged payload', async () => {
    const jsonHeaders = new Headers({ 'content-type': 'application/json' })
    const posts: { url: string; body: { body: string; requestId?: string; attachments?: { data: string }[] } }[] = []
    let failNext = true
    vi.stubGlobal('fetch', vi.fn(async (url: string, options?: RequestInit) => {
      if (options?.method === 'POST') {
        posts.push({ url, body: JSON.parse(String(options.body)) })
        if (failNext) {
          failNext = false
          return { ok: false, status: 502, headers: jsonHeaders, json: async () => ({ error: 'Retry.' }) }
        }
        return { ok: true, status: 201, headers: jsonHeaders, json: async () => ({}) }
      }
      const data: Record<string, unknown> = {
        '/api/notebooks': [{ id: 'demo/a', name: 'Alpha', description: null, issueCount: 1 }],
        '/api/notebooks/demo/a/issues': [
          { number: 2, title: 'Newer', state: 'open', body: 'Page text.', labels: [], assignee: null, updatedAt: '2026-02-01T00:00:00Z' },
        ],
        '/api/notebooks/demo/a/issues/2/comments': [],
      }
      return { ok: true, status: 200, headers: jsonHeaders, json: async () => data[url] ?? { assignee: null } }
    }))
    renderApp()
    await userEvent.click(await screen.findByRole('button', { name: 'Alpha' }))
    await userEvent.click(await screen.findByRole('button', { name: 'Newer' }))
    await userEvent.click(screen.getByRole('button', { name: 'Draw with pen' }))
    const layer = screen.getByLabelText('Drawing layer')
    vi.spyOn(layer, 'getBoundingClientRect').mockReturnValue({
      left: 0, top: 0, width: 100, height: 100, right: 100, bottom: 100, x: 0, y: 0, toJSON: () => ({}),
    } as DOMRect)
    fireEvent.pointerDown(layer, { pointerId: 1, pointerType: 'pen', clientX: 10, clientY: 10 })
    fireEvent.pointerUp(layer, { pointerId: 1, pointerType: 'pen' })

    const post = async () => {
      await userEvent.click(screen.getByRole('button', { name: 'Preview reply' }))
      const preview = screen.getByRole('dialog', { name: 'Preview reply' })
      await userEvent.click(within(preview).getByRole('button', { name: 'Post reply' }))
      return preview
    }
    const preview = await post()
    await within(preview).findByRole('alert')
    await userEvent.click(within(preview).getByRole('button', { name: 'Cancel' }))
    await post()
    await waitFor(() => expect(posts).toHaveLength(2))
    expect(posts[0].url).toBe('/api/repos/demo/a/issues/2/comments/images')
    expect(posts[1].body.requestId).toBe(posts[0].body.requestId)
    expect(posts[0].body.attachments?.[0].data).toBe('aW1hZ2Ux')

    // A successful post clears the drawing; a failed one is retried with a changed draft
    await userEvent.click(screen.getByRole('button', { name: 'Draw with pen' }))
    const nextLayer = screen.getByLabelText('Drawing layer')
    vi.spyOn(nextLayer, 'getBoundingClientRect').mockReturnValue({
      left: 0, top: 0, width: 100, height: 100, right: 100, bottom: 100, x: 0, y: 0, toJSON: () => ({}),
    } as DOMRect)
    fireEvent.pointerDown(nextLayer, { pointerId: 2, pointerType: 'pen', clientX: 20, clientY: 20 })
    fireEvent.pointerUp(nextLayer, { pointerId: 2, pointerType: 'pen' })
    failNext = true
    exportedImages.current = ['aW1hZ2Uy']
    const second = await post()
    await within(second).findByRole('alert')
    await userEvent.click(within(second).getByRole('button', { name: 'Cancel' }))
    await userEvent.type(screen.getByRole('textbox', { name: 'Reply' }), 'More.')
    await post()
    await waitFor(() => expect(posts).toHaveLength(4))
    expect(posts[2].body.requestId).not.toBe(posts[1].body.requestId)
    expect(posts[3].body.requestId).not.toBe(posts[2].body.requestId)
  })

  it('leaves the author line out of text selected in a history comment', async () => {
    const jsonHeaders = new Headers({ 'content-type': 'application/json' })
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      const data: Record<string, unknown> = {
        '/api/notebooks': [{ id: 'demo/a', name: 'Alpha', description: null, issueCount: 1 }],
        '/api/notebooks/demo/a/issues': [
          { number: 2, title: 'Newer', state: 'open', body: 'Page text.', labels: [], assignee: null, updatedAt: '2026-02-01T00:00:00Z' },
        ],
        '/api/notebooks/demo/a/issues/2/comments': [
          { id: 7, author: 'rosa', body: 'Earlier remark.', createdAt: '2026-02-01T00:00:00Z' },
        ],
      }
      return { ok: true, status: 200, headers: jsonHeaders, json: async () => data[url] ?? { assignee: null } }
    }))
    renderApp()
    await userEvent.click(await screen.findByRole('button', { name: 'Alpha' }))
    await userEvent.click(await screen.findByRole('button', { name: 'Newer' }))
    await userEvent.click(await screen.findByRole('button', { name: /rosa/ }))
    const pageBody = screen.getByText('Comment by rosa').closest('.page-body')!
    const range = document.createRange()
    range.selectNodeContents(pageBody)
    Range.prototype.getBoundingClientRect = () =>
      ({ left: 12, right: 100, top: 20, bottom: 40 }) as DOMRect
    const selection = window.getSelection()!
    selection.removeAllRanges()
    selection.addRange(range)
    await act(async () => { document.dispatchEvent(new Event('selectionchange')) })

    await userEvent.click(screen.getByRole('button', { name: 'Comment on selected text' }))
    const popup = screen.getByRole('dialog', { name: 'Comment on selected text' })
    expect(within(popup).getByText('Earlier remark.')).toBeInTheDocument()
    expect(within(popup).queryByText(/Comment by rosa/)).not.toBeInTheDocument()
  })

  it('previews a reply before posting it as an issue comment', async () => {
    const jsonHeaders = new Headers({ 'content-type': 'application/json' })
    const comments: { id: number; author: string; body: string; createdAt: string }[] = []
    const posted: { url: string; body: string }[] = []
    const fetchMock = vi.fn(async (url: string, options?: RequestInit) => {
      if (options?.method === 'POST') {
        const body = JSON.parse(String(options.body)) as { body: string }
        posted.push({ url, body: body.body })
        comments.push({
          id: 22,
          author: 'owner',
          body: body.body,
          createdAt: '2026-02-03T00:00:00Z',
        })
        return {
          ok: true,
          status: 201,
          headers: jsonHeaders,
          json: async () => ({}),
        }
      }
      return {
        ok: true,
        status: 200,
        headers: jsonHeaders,
        json: async () => {
          if (url === '/api/notebooks') {
            return [{ id: 'demo/a', name: 'Alpha', description: null, issueCount: 1 }]
          }
          if (url === '/api/notebooks/demo/a/issues') {
            return [
              { number: 2, title: 'Newer', state: 'open', body: 'Description.', labels: [], assignee: null, updatedAt: '2026-02-01T00:00:00Z' },
            ]
          }
          return comments
        },
      }
    })
    vi.stubGlobal('fetch', fetchMock)
    renderApp()
    await userEvent.click(await screen.findByRole('button', { name: 'Alpha' }))
    await userEvent.click(await screen.findByRole('button', { name: 'Newer' }))

    const reply = screen.getByRole('textbox', { name: 'Reply' })
    await userEvent.type(reply, 'Please review this.\nSecond line.')
    await userEvent.click(screen.getByRole('button', { name: 'Preview reply' }))
    const preview = screen.getByRole('dialog', { name: 'Preview reply' })
    expect(preview.querySelector('pre')?.textContent).toBe('Please review this.\nSecond line.')
    expect(fetchMock).not.toHaveBeenCalledWith(
      '/api/repos/demo/a/issues/2/comments',
      expect.objectContaining({ method: 'POST' }),
    )

    await userEvent.click(within(preview).getByRole('button', { name: 'Post reply' }))
    expect(posted).toEqual([{
      url: '/api/repos/demo/a/issues/2/comments',
      body: 'Please review this.\nSecond line.',
    }])
    expect(await screen.findByRole('button', { name: 'Comments (1)' })).toBeInTheDocument()
    expect(screen.queryByRole('dialog', { name: 'Preview reply' })).not.toBeInTheDocument()
    expect(reply).toHaveValue('')
    expect(reply).toHaveFocus()
  })

  describe('reply back', () => {
    const jsonHeaders = new Headers({ 'content-type': 'application/json' })

    function stubReplyBack(replyBack: { assignee: string | null }, assigned = true) {
      const posted: string[] = []
      vi.stubGlobal('fetch', vi.fn(async (url: string, options?: RequestInit) => {
        if (options?.method === 'POST') {
          posted.push(url)
          return {
            ok: true,
            status: 201,
            headers: jsonHeaders,
            json: async () => ({ comment: {}, assignee: replyBack.assignee, assigned }),
          }
        }
        const data: Record<string, unknown> = {
          '/api/notebooks': [{ id: 'demo/a', name: 'Alpha', description: null, issueCount: 1 }],
          '/api/notebooks/demo/a/issues': [
            { number: 2, title: 'Newer', state: 'open', body: 'Description.', labels: [], assignee: null, updatedAt: '2026-02-01T00:00:00Z' },
          ],
          '/api/repos/demo/a/issues/2/reply-back': replyBack,
        }
        return { ok: true, status: 200, headers: jsonHeaders, json: async () => data[url] ?? [] }
      }))
      return posted
    }

    async function openPreview() {
      renderApp()
      await userEvent.click(await screen.findByRole('button', { name: 'Alpha' }))
      await userEvent.click(await screen.findByRole('button', { name: 'Newer' }))
      await userEvent.type(screen.getByRole('textbox', { name: 'Reply' }), 'Done.')
      await userEvent.click(screen.getByRole('button', { name: 'Preview reply' }))
      return screen.getByRole('dialog', { name: 'Preview reply' })
    }

    it('makes Reply back the default when there is a previous assignee', async () => {
      const posted = stubReplyBack({ assignee: 'alice' })
      const preview = await openPreview()
      await userEvent.click(await within(preview).findByRole('button', { name: 'Reply back' }))
      expect(posted).toEqual(['/api/repos/demo/a/issues/2/reply-back'])
      expect(screen.queryByRole('dialog', { name: 'Preview reply' })).not.toBeInTheDocument()
    })

    it('lets the user choose a plain Reply from the dropdown', async () => {
      const posted = stubReplyBack({ assignee: 'alice' })
      const preview = await openPreview()
      await within(preview).findByRole('button', { name: 'Reply back' })
      await userEvent.click(within(preview).getByRole('button', { name: 'Choose how to reply' }))
      await userEvent.click(within(preview).getByRole('menuitem', { name: 'Reply' }))
      expect(posted).toEqual(['/api/repos/demo/a/issues/2/comments'])
    })

    it('disables Reply back and defaults to Reply without a previous assignee', async () => {
      const posted = stubReplyBack({ assignee: null })
      const preview = await openPreview()
      expect(within(preview).queryByRole('button', { name: 'Reply back' })).not.toBeInTheDocument()
      await userEvent.click(within(preview).getByRole('button', { name: 'Choose how to reply' }))
      expect(within(preview).getByRole('menuitem', { name: 'Reply back' })).toBeDisabled()
      await userEvent.click(within(preview).getByRole('menuitem', { name: 'Reply' }))
      expect(posted).toEqual(['/api/repos/demo/a/issues/2/comments'])
    })

    it('closes the menu on Escape before the preview', async () => {
      stubReplyBack({ assignee: 'alice' })
      const preview = await openPreview()
      await userEvent.click(await within(preview).findByRole('button', { name: 'Choose how to reply' }))
      expect(within(preview).getByRole('menu')).toBeInTheDocument()
      await userEvent.keyboard('{Escape}')
      expect(within(preview).queryByRole('menu')).not.toBeInTheDocument()
      expect(screen.getByRole('dialog', { name: 'Preview reply' })).toBeInTheDocument()
    })

    it('says the reply was posted when reassigning fails', async () => {
      const posted = stubReplyBack({ assignee: 'alice' }, false)
      const preview = await openPreview()
      await userEvent.click(await within(preview).findByRole('button', { name: 'Reply back' }))
      expect(await screen.findByRole('alert')).toHaveTextContent(
        'Your reply was posted, but the issue could not be assigned back to alice',
      )
      expect(posted).toHaveLength(1)
      expect(screen.getByRole('textbox', { name: 'Reply' })).toHaveValue('')
      await userEvent.click(screen.getByRole('button', { name: 'Dismiss' }))
      expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    })
  })

  it('keeps the reply available and reports an error when posting fails', async () => {
    const jsonHeaders = new Headers({ 'content-type': 'application/json' })
    vi.stubGlobal('fetch', vi.fn(async (url: string, options?: RequestInit) => {
      if (options?.method === 'POST') {
        return {
          ok: false,
          status: 502,
          headers: jsonHeaders,
          json: async () => ({ error: 'GitHub is unavailable.' }),
        }
      }
      const data: Record<string, unknown> = {
        '/api/notebooks': [{ id: 'demo/a', name: 'Alpha', description: null, issueCount: 1 }],
        '/api/notebooks/demo/a/issues': [
          { number: 2, title: 'Newer', state: 'open', body: 'Description.', labels: [], assignee: null, updatedAt: '2026-02-01T00:00:00Z' },
        ],
      }
      return {
        ok: true,
        status: 200,
        headers: jsonHeaders,
        json: async () => data[url] ?? [],
      }
    }))
    renderApp()
    await userEvent.click(await screen.findByRole('button', { name: 'Alpha' }))
    await userEvent.click(await screen.findByRole('button', { name: 'Newer' }))

    const reply = screen.getByRole('textbox', { name: 'Reply' })
    await userEvent.type(reply, 'Keep this draft.')
    await userEvent.click(screen.getByRole('button', { name: 'Preview reply' }))
    const preview = screen.getByRole('dialog', { name: 'Preview reply' })
    await userEvent.click(within(preview).getByRole('button', { name: 'Post reply' }))

    expect(await within(preview).findByRole('alert')).toHaveTextContent('GitHub is unavailable.')
    expect(within(preview).getByText('Keep this draft.')).toBeInTheDocument()
    await userEvent.click(within(preview).getByRole('button', { name: 'Cancel' }))
    expect(reply).toHaveValue('Keep this draft.')
  })

  it.each([
    [401, 'Could not load comments: Enter the access token of this Parauta server.'],
    [500, 'Could not load comments: Request failed (500)'],
  ])('shows a comment loading error for HTTP %s', async (status, errorMessage) => {
    const jsonHeaders = new Headers({ 'content-type': 'application/json' })
    const answers: Record<string, unknown> = {
      '/api/notebooks': [{ id: 'demo/a', name: 'Alpha', description: null, issueCount: 1 }],
      '/api/notebooks/demo/a/issues': [
        { number: 2, title: 'Newer', state: 'open', body: 'Description.', labels: [], assignee: null, updatedAt: '2026-02-01T00:00:00Z' },
      ],
    }
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      if (url.endsWith('/comments')) {
        return {
          ok: false,
          status,
          headers: jsonHeaders,
          json: async () => ({}),
        }
      }
      return {
        ok: true,
        status: 200,
        headers: jsonHeaders,
        json: async () => answers[url] ?? [],
      }
    }))
    renderApp()
    await userEvent.click(await screen.findByRole('button', { name: 'Alpha' }))
    await userEvent.click(await screen.findByRole('button', { name: 'Newer' }))

    expect(await screen.findByRole('alert')).toHaveTextContent(errorMessage)
    expect(screen.getByText('History', { exact: true })).toBeInTheDocument()
    expect(screen.queryByText(/History \(0 comments\)/)).not.toBeInTheDocument()
  })

  it('does not show a zero comment count while history is loading', async () => {
    type JsonResponse = {
      ok: boolean
      status: number
      headers: Headers
      json: () => Promise<unknown>
    }
    let resolveComments: (response: JsonResponse) => void = () => {}
    const pendingComments = new Promise<JsonResponse>((resolve) => {
      resolveComments = resolve
    })
    const jsonHeaders = new Headers({ 'content-type': 'application/json' })
    const answers: Record<string, unknown> = {
      '/api/notebooks': [{ id: 'demo/a', name: 'Alpha', description: null, issueCount: 1 }],
      '/api/notebooks/demo/a/issues': [
        { number: 2, title: 'Newer', state: 'open', body: 'Description.', labels: [], assignee: null, updatedAt: '2026-02-01T00:00:00Z' },
      ],
    }
    vi.stubGlobal('fetch', vi.fn((url: string) => {
      if (url.endsWith('/comments')) return pendingComments
      return Promise.resolve({
        ok: true,
        status: 200,
        headers: jsonHeaders,
        json: async () => answers[url] ?? [],
      })
    }))
    renderApp()
    await userEvent.click(await screen.findByRole('button', { name: 'Alpha' }))
    await userEvent.click(await screen.findByRole('button', { name: 'Newer' }))

    expect(await screen.findByRole('status')).toHaveTextContent('Loading comments')
    expect(screen.getByText('History', { exact: true })).toBeInTheDocument()
    expect(screen.queryByText(/History \(0 comments\)/)).not.toBeInTheDocument()
    resolveComments({
      ok: true,
      status: 200,
      headers: jsonHeaders,
      json: async () => [{ id: 21, author: 'sam', body: 'A note.', createdAt: '2026-02-02T00:00:00Z' }],
    })
    expect(await screen.findByText('History (1 comment)')).toBeInTheDocument()
  })

  it('expands and collapses comments in the comments panel', async () => {
    const jsonHeaders = new Headers({ 'content-type': 'application/json' })
    const answers: Record<string, unknown> = {
      '/api/notebooks': [{ id: 'demo/a', name: 'Alpha', description: null, issueCount: 1 }],
      '/api/notebooks/demo/a/issues': [
        { number: 2, title: 'Newer', state: 'open', body: 'Description.', labels: [], assignee: null, updatedAt: '2026-02-01T00:00:00Z' },
      ],
      '/api/notebooks/demo/a/issues/2/comments': [
        { id: 21, author: 'sam', body: 'A note.', createdAt: '2026-02-02T00:00:00Z' },
      ],
    }
    vi.stubGlobal('fetch', vi.fn(async (url: string) => ({
      ok: true,
      status: 200,
      headers: jsonHeaders,
      json: async () => answers[url] ?? [],
    })))
    renderApp()
    await userEvent.click(await screen.findByRole('button', { name: 'Alpha' }))
    await userEvent.click(await screen.findByRole('button', { name: 'Newer' }))

    const trigger = screen.getByRole('button', { name: 'Comments (1)' })
    await userEvent.click(trigger)
    const panel = screen.getByRole('dialog', { name: 'Comments panel' })
    const summary = within(panel).getByText('sam')
    const entry = summary.closest('details')
    expect(entry).not.toHaveAttribute('open')
    await userEvent.click(summary)
    expect(entry).toHaveAttribute('open')
    expect(within(panel).getByText('A note.')).toBeVisible()
    await userEvent.click(summary)
    expect(entry).not.toHaveAttribute('open')
    expect(within(panel).getByText('A note.')).not.toBeVisible()

    await userEvent.click(within(panel).getByRole('button', { name: 'Close comments' }))
    expect(screen.queryByRole('dialog', { name: 'Comments panel' })).not.toBeInTheDocument()
    expect(trigger).toHaveFocus()
  })

  it('keeps focus inside the comments panel when a retry replaces its button', async () => {
    let commentRequests = 0
    const jsonHeaders = new Headers({ 'content-type': 'application/json' })
    const answers: Record<string, unknown> = {
      '/api/notebooks': [{ id: 'demo/a', name: 'Alpha', description: null, issueCount: 1 }],
      '/api/notebooks/demo/a/issues': [
        { number: 2, title: 'Newer', state: 'open', body: 'Description.', labels: [], assignee: null, updatedAt: '2026-02-01T00:00:00Z' },
      ],
      '/api/notebooks/demo/a/issues/2/comments': [
        { id: 21, author: 'sam', body: 'A note.', createdAt: '2026-02-02T00:00:00Z' },
      ],
    }
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      if (url.endsWith('/comments') && commentRequests++ === 0) {
        return {
          ok: false,
          status: 500,
          headers: jsonHeaders,
          json: async () => ({}),
        }
      }
      return {
        ok: true,
        status: 200,
        headers: jsonHeaders,
        json: async () => answers[url] ?? [],
      }
    }))
    renderApp()
    await userEvent.click(await screen.findByRole('button', { name: 'Alpha' }))
    await userEvent.click(await screen.findByRole('button', { name: 'Newer' }))
    await userEvent.click(screen.getByRole('button', { name: 'Comments' }))

    const panel = screen.getByRole('dialog', { name: 'Comments panel' })
    expect(document.body.style.overflow).toBe('hidden')
    expect(document.documentElement.style.overflow).toBe('hidden')
    await userEvent.click(within(panel).getByRole('button', { name: 'Try again' }))
    expect(await within(panel).findByText('sam')).toBeInTheDocument()
    await userEvent.tab()
    expect(within(panel).getByRole('button', { name: 'Close comments' })).toHaveFocus()

    await userEvent.click(within(panel).getByRole('button', { name: 'Close comments' }))
    expect(document.body.style.overflow).toBe('')
    expect(document.documentElement.style.overflow).toBe('')
  })
})

describe('hiding and adding notebooks', () => {
  afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
    localStorage.clear()
  })

  const listed = [
    { id: 'demo/a', name: 'Alpha', description: null, issueCount: 2 },
    { id: 'demo/b', name: 'Beta', description: null, issueCount: 1 },
  ]

  it('opens a page with a context header and navigates with the dropdowns', async () => {
    const issues = [
      { number: 7, title: 'Water the plants', state: 'open', body: 'Every morning.', labels: [{ name: 'care', color: '2da44e' }], assignee: { login: 'sam', avatarUrl: null }, updatedAt: '2026-03-12T09:00:00Z' },
      { number: 8, title: 'Buy seeds', state: 'open', body: '', labels: [], assignee: null, updatedAt: '2026-03-10T09:00:00Z' },
    ]
    vi.stubGlobal('fetch', vi.fn(async (url: string) => ({
      ok: true,
      headers: new Headers({ 'content-type': 'application/json' }),
      json: async () => (url === '/api/notebooks' ? listed : url.endsWith('/issues') ? issues : []),
    })))
    renderApp()
    await userEvent.click(await screen.findByRole('button', { name: 'Alpha' }))
    await userEvent.click(await screen.findByRole('button', { name: 'Water the plants' }))

    expect(screen.getByRole('heading', { name: 'Water the plants' })).toBeInTheDocument()
    expect(screen.getByText('#7')).toBeInTheDocument()
    expect(screen.getByText('Every morning.')).toBeInTheDocument()
    expect(screen.getByText('care')).toBeInTheDocument()
    expect(screen.getByText('sam')).toBeInTheDocument()
    expect(screen.getByLabelText('Repository')).toHaveValue('demo/a')

    await userEvent.selectOptions(screen.getByLabelText('Issue'), '8')
    expect(screen.getByRole('heading', { name: 'Buy seeds' })).toBeInTheDocument()
    expect(screen.getByText('No description.')).toBeInTheDocument()

    await userEvent.selectOptions(screen.getByLabelText('Repository'), 'demo/b')
    expect(await screen.findByRole('heading', { name: 'Beta' })).toBeInTheDocument()
  })

  it('hides a notebook, remembers it and can show it again', async () => {
    mockFetch({ ok: true, json: async () => listed })
    renderApp()
    await userEvent.click(await screen.findByRole('button', { name: 'Hide Alpha' }))
    expect(screen.queryByRole('button', { name: 'Hide Alpha' })).not.toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Beta' })).toBeInTheDocument()
    expect(JSON.parse(localStorage.getItem('parauta.hidden')!)).toEqual(['demo/a'])

    await userEvent.click(screen.getByText('Hidden notebooks (1)'))
    await userEvent.click(screen.getByRole('button', { name: 'Show Alpha' }))
    expect(screen.getByRole('button', { name: 'Hide Alpha' })).toBeInTheDocument()
  })

  it('adds a notebook by URL', async () => {
    const fetchMock = mockFetch({ ok: true, json: async () => listed })
    renderApp()
    await userEvent.type(await screen.findByLabelText('Add a notebook by URL'), 'https://github.com/o/new-one.git/issues')
    fetchMock.mockResolvedValue({
      ok: true,
      status: 200,
      headers: new Headers({ 'content-type': 'application/json' }),
      json: async () => ({ id: 'o/new-one', name: 'o/new-one', description: 'Added.', issueCount: null, topics: ['parauta-plugin-diagram'] }),
    })
    await userEvent.click(screen.getByRole('button', { name: 'Add' }))

    expect(await screen.findByRole('heading', { name: 'o/new-one' })).toBeInTheDocument()
    expect(fetchMock).toHaveBeenLastCalledWith('/api/notebooks/o/new-one', expect.anything())
    expect(JSON.parse(localStorage.getItem('parauta.added')!)).toMatchObject([{ topics: ['parauta-plugin-diagram'] }])
  })

  it('backfills topics for notebooks added by URL before topics were stored', async () => {
    localStorage.setItem('parauta.added', JSON.stringify([{ id: 'o/old', name: 'o/old', description: null, issueCount: null }]))
    const fetchMock = vi.fn(async (url: string) => ({
      ok: true,
      status: 200,
      headers: new Headers({ 'content-type': 'application/json' }),
      json: async () =>
        url === '/api/notebooks'
          ? listed
          : url === '/api/notebooks/o/old'
            ? { id: 'o/old', name: 'o/old', description: null, issueCount: null, topics: ['parauta-plugin-diagram'] }
            : [],
    }))
    vi.stubGlobal('fetch', fetchMock)
    renderApp()
    await waitFor(() =>
      expect(JSON.parse(localStorage.getItem('parauta.added')!)).toMatchObject([{ id: 'o/old', topics: ['parauta-plugin-diagram'] }]),
    )
  })

  it('rejects text that is not a repository URL and reports unknown repositories', async () => {
    const fetchMock = mockFetch({ ok: true, json: async () => listed })
    renderApp()
    const input = await screen.findByLabelText('Add a notebook by URL')
    await userEvent.type(input, 'not a url')
    await userEvent.click(screen.getByRole('button', { name: 'Add' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Paste a GitHub repository URL')
    expect(fetchMock).toHaveBeenCalledTimes(2)

    fetchMock.mockResolvedValue({ ok: false, status: 404, headers: new Headers() })
    await userEvent.clear(input)
    await userEvent.type(input, 'o/missing')
    await userEvent.click(screen.getByRole('button', { name: 'Add' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('not found')
  })
})
