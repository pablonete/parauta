const MAX_DIAGRAMS = 10

export type DiagramSegment = { kind: 'text'; text: string } | { kind: 'diagram'; source: string }

// Splits a body into plain text and fenced ```mermaid blocks.
export function parseDiagramBody(text: string): DiagramSegment[] {
  const segments: DiagramSegment[] = []
  const fence = /^```mermaid[ \t]*\r?\n([\s\S]*?)\r?\n```[ \t]*$/gm
  let last = 0
  let diagrams = 0
  for (let match = fence.exec(text); match; match = fence.exec(text)) {
    if (diagrams >= MAX_DIAGRAMS) break
    if (match.index > last) segments.push({ kind: 'text', text: text.slice(last, match.index) })
    segments.push({ kind: 'diagram', source: match[1] })
    last = match.index + match[0].length
    diagrams += 1
  }
  if (last < text.length) segments.push({ kind: 'text', text: text.slice(last) })
  return segments
}
