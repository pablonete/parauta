interface DiagramNode {
  id: string
  label: string
  shape: 'rectangle' | 'rounded' | 'decision'
}

interface DiagramEdge {
  from: string
  to: string
  label: string
}

interface Diagram {
  direction: 'TB' | 'LR'
  nodes: DiagramNode[]
  edges: DiagramEdge[]
}

const NODE_LIMIT = 40
const EDGE_LIMIT = 80
const EDGE_PATTERN = /([A-Za-z0-9_]+)(?:\[[^\]]*\]|\([^)]*\)|\{[^}]*\})?\s*(-->|-.->|==>)\s*(?:\|([^|]*)\|\s*)?([A-Za-z0-9_]+)/g
const NODE_PATTERN = /([A-Za-z0-9_]+)(?:\[([^\]]*)\]|\(([^)]*)\)|\{([^}]*)\})/g
const FLOW_LINE_PATTERN = /^[A-Za-z0-9_]+(?:\[[^\]]*\]|\([^)]*\)|\{[^}]*\})?(?:\s*(?:-->|-.->|==>)(?:\|[^|]*\|)?\s*[A-Za-z0-9_]+(?:\[[^\]]*\]|\([^)]*\)|\{[^}]*\})?)*$/

export function parseDiagram(source: string): Diagram | null {
  const lines = source.split(/\r?\n/).map((line) => line.trim()).filter(Boolean)
  const header = lines.shift()?.match(/^(?:flowchart|graph)\s+(TB|TD|BT|LR|RL)$/i)
  if (!header) return null

  const nodes = new Map<string, DiagramNode>()
  const edges: DiagramEdge[] = []
  for (const line of lines) {
    if (!FLOW_LINE_PATTERN.test(line)) return null
    let nodeMatch: RegExpExecArray | null
    NODE_PATTERN.lastIndex = 0
    while ((nodeMatch = NODE_PATTERN.exec(line))) {
      if (!nodes.has(nodeMatch[1])) {
        nodes.set(nodeMatch[1], {
          id: nodeMatch[1],
          label: nodeMatch[2] ?? nodeMatch[3] ?? nodeMatch[4] ?? nodeMatch[1],
          shape: nodeMatch[4] !== undefined ? 'decision' : nodeMatch[3] !== undefined ? 'rounded' : 'rectangle',
        })
        if (nodes.size > NODE_LIMIT) return null
      }
    }

    EDGE_PATTERN.lastIndex = 0
    let edgeMatch: RegExpExecArray | null
    while ((edgeMatch = EDGE_PATTERN.exec(line))) {
      edges.push({ from: edgeMatch[1], to: edgeMatch[4], label: edgeMatch[3] ?? '' })
      if (edges.length > EDGE_LIMIT) return null
      for (const id of [edgeMatch[1], edgeMatch[4]]) {
        if (!nodes.has(id)) nodes.set(id, { id, label: id, shape: 'rectangle' })
      }
    }
    if (nodes.size > NODE_LIMIT || edges.length > EDGE_LIMIT) return null
  }

  if (nodes.size === 0) return null
  const direction = header[1].toUpperCase()
  const orderedNodes = [...nodes.values()]
  if (direction === 'BT' || direction === 'RL') orderedNodes.reverse()
  return {
    direction: direction === 'LR' || direction === 'RL' ? 'LR' : 'TB',
    nodes: orderedNodes,
    edges,
  }
}
