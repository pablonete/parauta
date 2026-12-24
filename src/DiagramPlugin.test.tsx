import { describe, expect, it } from 'vitest'
import { parseDiagram } from './diagram-parser'

describe('parseDiagram', () => {
  it('parses Mermaid flowcharts, node shapes, edge labels, and direction', () => {
    expect(parseDiagram('flowchart LR\nA[Start] --> B{Ready?}\nB -->|yes| C(Run)')).toEqual({
      direction: 'LR',
      nodes: [
        { id: 'A', label: 'Start', shape: 'rectangle' },
        { id: 'B', label: 'Ready?', shape: 'decision' },
        { id: 'C', label: 'Run', shape: 'rounded' },
      ],
      edges: [
        { from: 'A', to: 'B', label: '' },
        { from: 'B', to: 'C', label: 'yes' },
      ],
    })
  })

  it('rejects unsupported syntax and oversized diagrams', () => {
    expect(parseDiagram('sequenceDiagram\nAlice->>Bob: Hello')).toBeNull()
    expect(parseDiagram('flowchart TD\nsubgraph Group\nA[Node]\nend')).toBeNull()
    const nodes = Array.from({ length: 41 }, (_, index) => `N${index}[Node]`).join('\n')
    expect(parseDiagram(`flowchart TD\n${nodes}`)).toBeNull()
  })

  it('reverses declaration order for bottom-up and right-to-left flowcharts', () => {
    expect(parseDiagram('graph RL\nA[First] --> B[Last]')?.nodes.map((node) => node.id)).toEqual(['B', 'A'])
    expect(parseDiagram('flowchart BT\nA[First] --> B[Last]')?.nodes.map((node) => node.id)).toEqual(['B', 'A'])
  })
})
