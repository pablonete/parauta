import { useCallback, useEffect, useRef, useState, type FormEvent, type PointerEvent, type ReactNode } from 'react'
import { Button } from '@primer/react'
import { exportDrawingPng, type NumberedComment, type Stroke } from './drawing-export'

type Point = Stroke['points'][number]

type Mode = 'read' | 'pen' | 'finger' | 'comment'
type PageCommentMarker = NumberedComment & { text: string }

export default function PageDrawing({
  children,
  onModeChange,
  onDrawingChange,
}: {
  children: ReactNode
  onModeChange?: (mode: Mode) => void
  onDrawingChange?: (drawing: {
    exportPng: () => Promise<string[]>
    comments: PageCommentMarker[]
  } | null) => void
}) {
  const [mode, setModeState] = useState<Mode>('read')
  const setMode = (next: Mode) => {
    setModeState(next)
    onModeChange?.(next)
  }
  const [strokes, setStrokes] = useState<Stroke[]>([])
  const [comments, setComments] = useState<PageCommentMarker[]>([])
  const [pendingComment, setPendingComment] = useState<Point | null>(null)
  const [commentText, setCommentText] = useState('')
  const activeStroke = useRef<number | null>(null)
  const pageRef = useRef<HTMLDivElement>(null)
  const strokesRef = useRef<Stroke[]>([])
  const commentsRef = useRef<PageCommentMarker[]>([])
  useEffect(() => {
    strokesRef.current = strokes
  }, [strokes])
  useEffect(() => {
    commentsRef.current = comments
  }, [comments])
  const exportPng = useCallback(
    () => exportDrawingPng(pageRef.current!, strokesRef.current, commentsRef.current),
    [],
  )
  const hasDrawing = strokes.length > 0 || comments.length > 0
  useEffect(() => {
    onDrawingChange?.(hasDrawing ? { exportPng, comments } : null)
    return () => onDrawingChange?.(null)
  }, [hasDrawing, exportPng, onDrawingChange, comments])
  const scrollTouches = useRef(new Map<number, number>())

  const point = (event: PointerEvent<SVGSVGElement>): Point => {
    const rect = event.currentTarget.getBoundingClientRect()
    return {
      x: Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width)),
      y: Math.max(0, Math.min(1, (event.clientY - rect.top) / rect.height)),
    }
  }
  const start = (event: PointerEvent<SVGSVGElement>) => {
    if (mode === 'comment') {
      if (event.pointerType === 'touch' && pendingComment) return
      setPendingComment(point(event))
      setCommentText('')
      return
    }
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
  const addComment = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const text = commentText.trim()
    if (!pendingComment || !text) return
    const { width, height } = pageRef.current!.getBoundingClientRect()
    setComments((current) => [...current, {
      number: current.length + 1,
      text,
      ...pendingComment,
      width: Math.round(width),
      height: Math.round(height),
    }])
    setPendingComment(null)
    setCommentText('')
  }

  return (
    <>
      <div className="drawing-controls" aria-label="Drawing controls">
        <Button aria-pressed={mode === 'read'} onClick={() => setMode('read')}>Read</Button>
        <Button aria-pressed={mode === 'pen'} onClick={() => setMode('pen')}>Draw with pen</Button>
        <Button aria-pressed={mode === 'finger'} onClick={() => setMode('finger')}>Draw with finger</Button>
        <Button aria-pressed={mode === 'comment'} onClick={() => setMode('comment')}>Add numbered comment</Button>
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
      {(mode !== 'read' || hasDrawing) && (
        <p className="drawing-notice">
          Drawings and numbered comments are temporary: leaving this page or changing history discards them. Drawings are attached as an image and numbered comments are included in the image and reply.
        </p>
      )}
      <div className="drawing-page" ref={pageRef}>
        {children}
        <svg
          className={`drawing-layer${mode === 'read' || pendingComment ? ' drawing-layer-read' : ''}`}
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
        {comments.map(({ number, x, y }) => (
          <span
            key={number}
            className="drawing-marker"
            style={{ left: `${x * 100}%`, top: `${y * 100}%` }}
            role="img"
            aria-label={`Comment ${number}`}
          >
            {number}
          </span>
        ))}
        {pendingComment && (
          <form
            className="drawing-comment-editor"
            style={{ left: `${pendingComment.x * 100}%`, top: `${pendingComment.y * 100}%` }}
            onSubmit={addComment}
          >
            <label htmlFor="drawing-comment-text">Comment {comments.length + 1}</label>
            <textarea
              id="drawing-comment-text"
              autoFocus
              value={commentText}
              onChange={(event) => setCommentText(event.target.value)}
            />
            <div className="drawing-comment-actions">
              <Button type="button" onClick={() => setPendingComment(null)}>Cancel</Button>
              <Button type="submit" variant="primary" disabled={!commentText.trim()}>Add comment</Button>
            </div>
          </form>
        )}
      </div>
      {comments.length > 0 && (
        <ol className="drawing-comment-list" aria-label="Numbered drawing comments">
          {comments.map(({ number, text, x, y }) => (
            <li key={number}>
              ({Math.round(x * 100)}% from left, {Math.round(y * 100)}% from top) {text}
            </li>
          ))}
        </ol>
      )}
    </>
  )
}
