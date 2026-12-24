import { useId } from 'react'
import { parseDiagram } from './diagram-parser'

export default function DiagramPlugin({ source }: { source: string }) {
  const diagram = parseDiagram(source)
  const markerId = `diagram-arrow-${useId().replace(/[^A-Za-z0-9_-]/g, '')}`
  if (!diagram) {
    return (
      <div className="diagram-fallback">
        <p role="status">This diagram uses syntax the built-in renderer does not support. Its source is shown below.</p>
        <pre>{source}</pre>
      </div>
    )
  }

  const horizontal = diagram.direction === 'LR'
  const nodeWidth = horizontal ? 150 : 220
  const nodeHeight = 56
  const gap = horizontal ? 90 : 70
  const width = horizontal ? diagram.nodes.length * (nodeWidth + gap) : nodeWidth + 32
  const height = horizontal ? nodeHeight + 48 : diagram.nodes.length * (nodeHeight + gap)
  const points = new Map(
    diagram.nodes.map((node, index) => [
      node.id,
      horizontal
        ? { x: 16 + index * (nodeWidth + gap), y: 20 }
        : { x: 16, y: 20 + index * (nodeHeight + gap) },
    ]),
  )

  return (
    <div className="diagram-scroll" role="region" aria-label="Diagram">
      <svg
        className="diagram-canvas"
        role="img"
        aria-label={`Flowchart with ${diagram.nodes.length} nodes: ${diagram.nodes.map((node) => node.label).join(', ')}`}
        viewBox={`0 0 ${width} ${height}`}
        xmlns="http://www.w3.org/2000/svg"
      >
        <defs>
          <marker id={markerId} viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
            <path d="M 0 0 L 10 5 L 0 10 z" />
          </marker>
        </defs>
        {diagram.edges.map((edge, index) => {
          const from = points.get(edge.from)!
          const to = points.get(edge.to)!
          const x1 = horizontal ? from.x + nodeWidth : from.x + nodeWidth / 2
          const y1 = horizontal ? from.y + nodeHeight / 2 : from.y + nodeHeight
          const x2 = horizontal ? to.x : to.x + nodeWidth / 2
          const y2 = horizontal ? to.y + nodeHeight / 2 : to.y
          return (
            <g key={`${edge.from}-${edge.to}-${index}`}>
              <path className="diagram-edge" d={`M ${x1} ${y1} L ${x2} ${y2}`} markerEnd={`url(#${markerId})`} />
              {edge.label && <text className="diagram-edge-label" x={(x1 + x2) / 2} y={(y1 + y2) / 2 - 7}>{edge.label}</text>}
            </g>
          )
        })}
        {diagram.nodes.map((node) => {
          const point = points.get(node.id)!
          const x = point.x
          const y = point.y
          const shape = node.shape === 'decision'
            ? `M ${x + nodeWidth / 2} ${y} L ${x + nodeWidth} ${y + nodeHeight / 2} L ${x + nodeWidth / 2} ${y + nodeHeight} L ${x} ${y + nodeHeight / 2} Z`
            : undefined
          return (
            <g key={node.id} className="diagram-node">
              {shape
                ? <path d={shape} />
                : <rect x={x} y={y} width={nodeWidth} height={nodeHeight} rx={node.shape === 'rounded' ? 18 : 6} />}
              <text x={x + nodeWidth / 2} y={y + nodeHeight / 2} textAnchor="middle" dominantBaseline="middle">{node.label}</text>
            </g>
          )
        })}
      </svg>
    </div>
  )
}
