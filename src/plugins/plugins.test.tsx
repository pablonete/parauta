import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import CommonsContent from './CommonsContent'
import DiagramContent from './DiagramContent'
import { parseDiagramBody } from './parse-diagram-body'
import { formatTimestamp, parseVideoBody } from './parse-video-body'
import AppContent from './AppContent'
import { parseAppBody } from './parse-app-body'
import VideoContent from './VideoContent'
import { selectPlugin } from './registry'

const mermaid = vi.hoisted(() => ({
  initialize: vi.fn(),
  render: vi.fn(async (_id: string, source: string) => {
    if (source.includes('broken')) throw new Error('Parse error')
    return { svg: '<svg xmlns="http://www.w3.org/2000/svg"><text>ok</text></svg>' }
  }),
}))
vi.mock('mermaid', () => ({ default: mermaid }))

describe('selectPlugin', () => {
  it('uses the standard renderer without a plugin topic', () => {
    expect(selectPlugin(undefined)).toEqual({ kind: 'standard' })
    expect(selectPlugin(['notes'])).toEqual({ kind: 'standard' })
  })

  it('selects the bundled diagram plugin', () => {
    const selection = selectPlugin(['notes', 'parauta-plugin-diagram'])
    expect(selection.kind === 'plugin' && selection.plugin.id).toBe('diagram')
  })

  it('selects the bundled Commons plugin', () => {
    const selection = selectPlugin(['parauta-plugin-commons'])
    expect(selection.kind === 'plugin' && selection.plugin.id).toBe('commons')
  })

  it('selects the bundled video plugin', () => {
    const selection = selectPlugin(['parauta-plugin-video'])
    expect(selection.kind === 'plugin' && selection.plugin.id).toBe('video')
  })

  it('keeps the standard renderer and explains unknown or multiple plugins', () => {
    expect(selectPlugin(['parauta-plugin-unknown'])).toMatchObject({ kind: 'notice' })
    expect(selectPlugin(['parauta-plugin-diagram', 'parauta-plugin-other'])).toMatchObject({ kind: 'notice' })
  })
})

describe('parseDiagramBody', () => {
  it('splits text and mermaid fences', () => {
    expect(parseDiagramBody('Intro\n```mermaid\nflowchart LR\n  A --> B\n```\nOutro')).toEqual([
      { kind: 'text', text: 'Intro\n' },
      { kind: 'diagram', source: 'flowchart LR\n  A --> B' },
      { kind: 'text', text: '\nOutro' },
    ])
  })

  it('handles indented and longer fences and skips mermaid examples inside other fences', () => {
    expect(parseDiagramBody('   ```mermaid\nA --> B\n   ```')).toEqual([{ kind: 'diagram', source: 'A --> B' }])
    expect(parseDiagramBody('````mermaid\nA\n```\nB\n````')).toEqual([{ kind: 'diagram', source: 'A\n```\nB' }])
    const example = '````md\n```mermaid\nA --> B\n```\n````'
    expect(parseDiagramBody(example)).toEqual([{ kind: 'text', text: example }])
  })

  it('leaves other code fences as text', () => {
    expect(parseDiagramBody('```js\nalert(1)\n```')).toEqual([{ kind: 'text', text: '```js\nalert(1)\n```' }])
  })
})

describe('DiagramContent', () => {
  afterEach(cleanup)

  it('renders a diagram as an inert image with strict security', async () => {
    render(<DiagramContent text={'```mermaid\nflowchart LR\n  A --> B\n```'} />)
    const image = await screen.findByRole('img')
    expect(image.getAttribute('src')).toMatch(/^data:image\/svg\+xml/)
    expect(mermaid.initialize).toHaveBeenCalledWith(expect.objectContaining({ securityLevel: 'strict' }))
    expect(screen.getByText('Diagram source')).toBeInTheDocument()
  })

  it('shows the source as text when a diagram cannot be rendered', async () => {
    render(<DiagramContent text={'```mermaid\nbroken <img src=x onerror=alert(1)>\n```'} />)
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not render this diagram')
    expect(document.querySelector('img')).toBeNull()
    expect(screen.getByText(/broken <img src=x/)).toBeInTheDocument()
  })
})

describe('parseVideoBody', () => {
  it('turns lines holding only an https media link into videos', () => {
    expect(parseVideoBody('Watch:\nhttps://example.com/a.mp4?x=1\nafter')).toEqual([
      { kind: 'text', text: 'Watch:' },
      { kind: 'video', url: 'https://example.com/a.mp4?x=1' },
      { kind: 'text', text: 'after' },
    ])
  })

  it('keeps unsafe, inline and non-media links as text', () => {
    for (const line of ['http://example.com/a.mp4', 'javascript:alert(1).mp4', 'see https://example.com/a.mp4', 'https://example.com/page', 'https://example.com/a.mp4"onerror=x']) {
      expect(parseVideoBody(line)).toEqual([{ kind: 'text', text: line }])
    }
  })

  it('rejects oversized lines quickly', () => {
    const line = `https://example.com/${'a.'.repeat(33_000)}x`
    const started = performance.now()
    expect(parseVideoBody(line)).toEqual([{ kind: 'text', text: line }])
    expect(performance.now() - started).toBeLessThan(200)
  })

  it('formats timestamps', () => {
    expect(formatTimestamp(0)).toBe('0:00')
    expect(formatTimestamp(5.9)).toBe('0:05')
    expect(formatTimestamp(754)).toBe('12:34')
    expect(formatTimestamp(3725)).toBe('1:02:05')
    expect(formatTimestamp(Number.NaN)).toBe('0:00')
  })
})

describe('VideoContent', () => {
  afterEach(cleanup)

  it('plays a linked video and offers a timestamped comment', () => {
    const onReplyText = vi.fn()
    const { container } = render(<VideoContent text={'Clip\nhttps://example.com/a.mp4'} onReplyText={onReplyText} />)
    const video = container.querySelector('video')!
    expect(video.getAttribute('src')).toBe('https://example.com/a.mp4')
    video.currentTime = 5
    fireEvent.click(screen.getByRole('button', { name: 'Comment at current time' }))
    expect(onReplyText).toHaveBeenCalledWith('0:05 ')
  })
})

describe('CommonsContent', () => {
  afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
  })

  it('searches Commons videos and uses the video reply control', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({
      query: {
        pages: {
          1: {
            title: 'File:Ocean.webm',
            imageinfo: [{
              url: 'https://upload.wikimedia.org/wikipedia/commons/a/a0/Ocean.webm',
              descriptionurl: 'https://commons.wikimedia.org/wiki/File:Ocean.webm',
              extmetadata: { LicenseShortName: { value: 'CC BY-SA 4.0' } },
            }],
          },
        },
      },
    }), { status: 200, headers: { 'Content-Type': 'application/json' } })))
    const onReplyText = vi.fn()
    const { container } = render(<CommonsContent isDescription text={'Review this.\ncommons: ocean rescue'} onReplyText={onReplyText} />)

    expect(await screen.findByRole('link', { name: 'Ocean.webm' })).toHaveAttribute(
      'href',
      'https://commons.wikimedia.org/wiki/File:Ocean.webm',
    )
    expect(screen.getByText('License: CC BY-SA 4.0')).toBeInTheDocument()
    expect(screen.getByText('Review this.')).toBeInTheDocument()
    const video = container.querySelector('video')!
    expect(video).toHaveAttribute('src', 'https://upload.wikimedia.org/wikipedia/commons/a/a0/Ocean.webm')
    video.currentTime = 12
    fireEvent.click(screen.getByRole('button', { name: 'Comment at current time' }))
    expect(onReplyText).toHaveBeenCalledWith('0:12 ')
    expect(fetch).toHaveBeenCalledWith(expect.stringContaining('gsrsearch=filetype%3Avideo'), expect.objectContaining({ signal: expect.any(AbortSignal) }))
  })

  it('keeps ordinary video rendering without a Commons command', () => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    const { container } = render(<CommonsContent text="https://example.com/clip.webm" />)
    expect(container.querySelector('video')).toHaveAttribute('src', 'https://example.com/clip.webm')
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('shows explicit errors for invalid searches and network failures', async () => {
    render(<CommonsContent isDescription text="commons:" />)
    expect(await screen.findByRole('alert')).toHaveTextContent(/add search terms/i)
    cleanup()

    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    render(<CommonsContent isDescription text={`commons: ${'x'.repeat(201)}`} />)
    expect(await screen.findByRole('alert')).toHaveTextContent(/200 characters or fewer/)
    expect(fetchMock).not.toHaveBeenCalled()
    cleanup()

    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')))
    render(<CommonsContent isDescription text="commons: boats" />)
    expect(await screen.findByRole('alert')).toHaveTextContent(/offline/)
    cleanup()

    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('', { status: 503 })))
    render(<CommonsContent isDescription text="commons: boats" />)
    expect(await screen.findByRole('alert')).toHaveTextContent(/HTTP 503/)
  })
})

describe('parseAppBody', () => {
  it('turns lines holding only an https link into apps', () => {
    expect(parseAppBody('Try:\nhttps://example.com/app?x=1\nafter')).toEqual([
      { kind: 'text', text: 'Try:' },
      { kind: 'app', url: 'https://example.com/app?x=1' },
      { kind: 'text', text: 'after' },
    ])
  })

  it('keeps unsafe and inline links as text', () => {
    for (const line of ['http://example.com/', 'javascript:alert(1)', 'data:text/html,<b>x</b>', 'see https://example.com/', 'https://user:pw@example.com/', 'https://example.com/"onload=x']) {
      expect(parseAppBody(line)).toEqual([{ kind: 'text', text: line }])
    }
  })
})

describe('AppContent', () => {
  afterEach(cleanup)

  it('embeds the app in a sandboxed frame without same-origin access', () => {
    const onReplyText = vi.fn()
    const { container } = render(<AppContent text={'<b>hi</b>\nhttps://example.com/app'} onReplyText={onReplyText} />)
    const frame = container.querySelector('iframe')!
    expect(frame.getAttribute('src')).toBe('https://example.com/app')
    const sandbox = frame.getAttribute('sandbox')!
    expect(sandbox).not.toContain('allow-same-origin')
    expect(sandbox).not.toContain('allow-top-navigation')
    expect(container.querySelector('b')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Comment on this app' }))
    expect(onReplyText).toHaveBeenCalledWith('Re https://example.com/app: ')
  })
})
