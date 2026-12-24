import { useEffect, useState } from 'react'
import type { PagePluginProps } from './registry'
import { parseDiagramBody } from './parse-diagram-body'

const MAX_SOURCE_LENGTH = 20_000

type Mermaid = (typeof import('mermaid'))['default']
let mermaidPromise: Promise<Mermaid> | null = null
// Mermaid renders one diagram at a time.
let queue: Promise<unknown> = Promise.resolve()
let counter = 0

function loadMermaid() {
  mermaidPromise ??= import('mermaid').then(({ default: mermaid }) => {
    // Strict security level sanitizes labels and disables click handlers; plain SVG text
    // (no foreignObject HTML) lets the result be shown as an inert image.
    mermaid.initialize({
      startOnLoad: false,
      securityLevel: 'strict',
      // Not in Mermaid's published types, but honoured at runtime.
      ...({ htmlLabels: false } as object),
      maxTextSize: MAX_SOURCE_LENGTH,
      flowchart: { useMaxWidth: false },
      sequence: { useMaxWidth: false },
      class: { useMaxWidth: false },
      state: { useMaxWidth: false },
      er: { useMaxWidth: false },
      gantt: { useMaxWidth: false },
    })
    return mermaid
  })
  // A failed import (for example a network error) is retried on the next render.
  mermaidPromise.catch(() => {
    mermaidPromise = null
  })
  return mermaidPromise
}

function renderDiagram(source: string): Promise<string> {
  const run = async () => {
    const mermaid = await loadMermaid()
    const { svg } = await mermaid.render(`parauta-diagram-${counter++}`, source)
    return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`
  }
  const result = queue.then(run, run)
  queue = result.catch(() => undefined)
  return result
}

type Rendered = { source: string; image: string | null; failed: boolean }

function DiagramBlock({ source }: { source: string }) {
  const [rendered, setRendered] = useState<Rendered | null>(null)
  useEffect(() => {
    let cancelled = false
    const tooLong = source.length > MAX_SOURCE_LENGTH
    const result = tooLong ? Promise.reject(new Error('too long')) : renderDiagram(source)
    result.then(
      (image) => !cancelled && setRendered({ source, image, failed: false }),
      () => !cancelled && setRendered({ source, image: null, failed: true }),
    )
    return () => {
      cancelled = true
    }
  }, [source])
  const current = rendered?.source === source ? rendered : null
  return (
    <figure className="diagram-figure">
      {!current && <p role="status" className="diagram-status">Rendering diagram…</p>}
      {current?.image && <img className="diagram-image" src={current.image} alt={`Diagram:\n${source}`} />}
      {current?.failed && <p role="alert" className="diagram-status">Could not render this diagram. Its source is shown below.</p>}
      <details className="diagram-source" open={current?.failed}>
        <summary>Diagram source</summary>
        <pre>{source}</pre>
      </details>
    </figure>
  )
}

export default function DiagramContent({ text }: PagePluginProps) {
  return (
    <>
      {parseDiagramBody(text).map((segment, index) =>
        segment.kind === 'text' ? (
          <span key={index}>{segment.text}</span>
        ) : (
          <DiagramBlock key={index} source={segment.source} />
        ),
      )}
    </>
  )
}
