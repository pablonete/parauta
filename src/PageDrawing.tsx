import { useCallback, useEffect, useRef, useState, type PointerEvent, type ReactNode } from 'react'
import { Button } from '@primer/react'
import { exportDrawingPng, type Stroke } from './drawing-export'

type Point = Stroke['points'][number]

type Mode = 'read' | 'pen' | 'finger'

export default function PageDrawing({
  children,
  onModeChange,
  onExportChange,
}: {
  children: ReactNode
  onModeChange?: (mode: Mode) => void
  onExportChange?: (exportPng: (() => Promise<string[]>) | null) => void
}) {
  const [mode, setModeState] = useState<Mode>('read')
  const setMode = (next: Mode) => {
    setModeState(next)
    onModeChange?.(next)
  }
  const [strokes, setStrokes] = useState<Stroke[]>([])
  const activeStroke = useRef<number | null>(null)
  const pageRef = useRef<HTMLDivElement>(null)
  const strokesRef = useRef<Stroke[]>([])
  useEffect(() => {
    strokesRef.current = strokes
  }, [strokes])
  const exportPng = useCallback(
    () => exportDrawingPng(pageRef.current!, strokesRef.current),
    [],
  )
  const hasStrokes = strokes.length > 0
  useEffect(() => {
    onExportChange?.(hasStrokes ? exportPng : null)
    return () => onExportChange?.(null)
  }, [hasStrokes, exportPng, onExportChange])
  const scrollTouches = useRef(new Map<number, number>())

  const point = (event: PointerEvent<SVGSVGElement>): Point => {
    const rect = event.currentTarget.getBoundingClientRect()
    return {
      x: Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width)),
      y: Math.max(0, Math.min(1, (event.clientY - rect.top) / rect.height)),
    }
  }
  const start = (event: PointerEvent<SVGSVGElement>) => {
    if (event.pointerType === 'touch' && mode === 'pen') {
      if (activeStroke.current !== null) return
      scrollTouches.current.set(event.pointerId, event.clientY)
    } else if (activeStroke.current === null && (event.pointerType !== 'touch' || mode === 'finger')) {
      activeStroke.current = event.pointerId
      scrollTouches.current.clear()
      const firstPoint = point(event)
      const { width, height } = event.currentTarget.getBoundingClientRect()
      setStrokes((current) => [...current, { width: Math.round(width), height: Math.round(height), points: [firstPoint] }])
    } else return
    if (event.isTrusted) event.currentTarget.setPointerCapture(event.pointerId)
  }
  const move = (event: PointerEvent<SVGSVGElement>) => {
    const previousY = scrollTouches.current.get(event.pointerId)
    if (previousY !== undefined) {
      scrollTouches.current.set(event.pointerId, event.clientY)
      // Only the first touch scrolls, so extra fingers don't multiply the speed
      if (scrollTouches.current.keys().next().value === event.pointerId) window.scrollBy(0, previousY - event.clientY)
    } else if (activeStroke.current === event.pointerId) {
      const next = point(event)
      setStrokes((current) => current.map((stroke, index) =>
        index === current.length - 1 ? { ...stroke, points: [...stroke.points, next] } : stroke,
      ))
    }
  }
  const stop = (event: PointerEvent<SVGSVGElement>) => {
    scrollTouches.current.delete(event.pointerId)
    if (activeStroke.current === event.pointerId) activeStroke.current = null
  }

  return (
    <>
      <div className="drawing-controls" aria-label="Drawing controls">
        <Button aria-pressed={mode === 'read'} onClick={() => setMode('read')}>Read</Button>
        <Button aria-pressed={mode === 'pen'} onClick={() => setMode('pen')}>Draw with pen</Button>
        <Button aria-pressed={mode === 'finger'} onClick={() => setMode('finger')}>Draw with finger</Button>
        <Button
          disabled={strokes.length === 0}
          onClick={() => {
            activeStroke.current = null
            setStrokes((current) => current.slice(0, -1))
          }}
        >
          Undo stroke
        </Button>
      </div>
      {(mode !== 'read' || strokes.length > 0) && (
        <p className="drawing-notice">
          Drawings are temporary: leaving this page or changing history discards them. They are attached to your reply as an image.
        </p>
      )}
      <div className="drawing-page" ref={pageRef}>
        {children}
        <svg
          className={`drawing-layer${mode === 'read' ? ' drawing-layer-read' : ''}`}
          aria-label="Drawing layer"
          viewBox="0 0 1000 1000"
          preserveAspectRatio="none"
          onPointerDown={start}
          onPointerMove={move}
          onPointerUp={stop}
          onPointerCancel={stop}
          onLostPointerCapture={stop}
        >
          {strokes.map(({ points }, index) => (
            <polyline
              key={index}
              points={[...points, points[points.length - 1]].map(({ x, y }) => `${x * 1000},${y * 1000}`).join(' ')}
              fill="none"
              stroke="#cf222e"
              strokeWidth="3"
              strokeLinecap="round"
              strokeLinejoin="round"
              vectorEffect="non-scaling-stroke"
            />
          ))}
        </svg>
      </div>
    </>
  )
}
