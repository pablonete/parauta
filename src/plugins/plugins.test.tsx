import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import DiagramContent from './DiagramContent'
import { parseDiagramBody } from './parse-diagram-body'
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
