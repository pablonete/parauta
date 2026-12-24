const MAX_DIAGRAMS = 10

export type DiagramSegment = { kind: 'text'; text: string } | { kind: 'diagram'; source: string }

const OPENING = /^ {0,3}(`{3,})[ \t]*([^`\s]*)[^`]*$/

// Splits a body into plain text and fenced ```mermaid blocks. Other code
// fences are skipped as a whole, so a mermaid example inside them stays text.
export function parseDiagramBody(text: string): DiagramSegment[] {
  const lines = text.split('\n')
  const segments: DiagramSegment[] = []
  let pending: string[] = []
  let diagrams = 0
  const flushText = () => {
    if (pending.length) segments.push({ kind: 'text', text: pending.join('\n') })
    pending = []
  }
  for (let index = 0; index < lines.length; index++) {
    const opening = OPENING.exec(lines[index].replace(/\r$/, ''))
    if (!opening) {
      pending.push(lines[index])
      continue
    }
    const closing = new RegExp(`^ {0,3}\`{${opening[1].length},}[ \\t]*$`)
    let end = index + 1
    while (end < lines.length && !closing.test(lines[end].replace(/\r$/, ''))) end++
    if (end >= lines.length) {
      pending.push(...lines.slice(index))
      break
    }
    if (opening[2] === 'mermaid' && diagrams < MAX_DIAGRAMS) {
      const trailing = pending.length ? `${pending.join('\n')}\n` : ''
      pending = []
      if (trailing) segments.push({ kind: 'text', text: trailing })
      segments.push({ kind: 'diagram', source: lines.slice(index + 1, end).join('\n').replace(/\r$/gm, '') })
      diagrams++
      if (end + 1 < lines.length) pending = ['']
    } else {
      pending.push(...lines.slice(index, end + 1))
    }
    index = end
  }
  flushText()
  return segments
}
