import { useCallback, useEffect, useRef, useState, type ClipboardEvent, type MouseEvent, type PointerEvent, type ReactNode } from 'react'
import { Button } from '@primer/react'
import { captureVideoFrames, decodePastedImage, exportDrawingPng, imageIndexes, type Pin, type Stroke, type VideoFrame } from './drawing-export'

type Point = Stroke['points'][number]

type Mode = 'read' | 'pen' | 'finger' | 'comment'

export type DrawingExport = {
  exportPng: () => Promise<string[]>
  pins: (Pin & { image: number })[]
  imageCount: number
  hasStrokes: boolean
  hasImage: boolean
  // A video in the image shows black, because its host does not allow reading frames.
  blackFrames: boolean
}

function readPastedImage(file: File): Promise<string> {
  if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
    return Promise.reject(new Error('Paste a PNG, JPEG, or WebP image.'))
  }
  if (file.size > 10 * 1024 * 1024) {
    return Promise.reject(new Error('The pasted image must be 10 MB or smaller.'))
  }
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => {
      if (typeof reader.result === 'string') resolve(reader.result)
      else reject(new Error('Could not read the pasted image.'))
    }
    reader.onerror = () => reject(new Error('Could not read the pasted image.'))
    reader.readAsDataURL(file)
  })
}

export default function PageDrawing({
  children,
  onModeChange,
  onExportChange,
  markingDisabled = false,
}: {
  children: ReactNode
  markingDisabled?: boolean
  onModeChange?: (mode: Mode) => void
  onExportChange?: (drawing: DrawingExport | null) => void
}) {
  const [mode, setModeState] = useState<Mode>('read')
  const setMode = (next: Mode) => {
    // A paused video keeps the frame that is exported with the marks.
    if (next !== 'read') pageRef.current?.querySelectorAll('video').forEach((video) => video.pause())
    setModeState(next)
    onModeChange?.(next)
  }
  const [strokes, setStrokes] = useState<Stroke[]>([])
  const [pastedImage, setPastedImage] = useState<string | null>(null)
  const [imageSize, setImageSize] = useState<{ width: number; height: number } | null>(null)
  const [pasteError, setPasteError] = useState<string | null>(null)
  const activeStroke = useRef<number | null>(null)
  const pageRef = useRef<HTMLDivElement>(null)
  const strokesRef = useRef<Stroke[]>([])
  const imageSizeRef = useRef<{ width: number; height: number } | null>(null)
  useEffect(() => {
    strokesRef.current = strokes
  }, [strokes])
  useEffect(() => {
    imageSizeRef.current = imageSize
  }, [imageSize])
  const [pins, setPins] = useState<Pin[]>([])
  const [pending, setPending] = useState<Omit<Pin, 'number' | 'text'> | null>(null)
  const [pendingText, setPendingText] = useState('')
  // A comment whose text is typed but not yet added still counts, so it is never dropped
  const allPins: Pin[] =
    pending && pendingText.trim()
      ? [...pins, { ...pending, number: pins.length + 1, text: pendingText.trim() }]
      : pins
  const pinsRef = useRef<Pin[]>([])
  useEffect(() => {
    pinsRef.current = allPins
  })
  const framesRef = useRef<VideoFrame[]>([])
  const exportPng = useCallback(
    () => exportDrawingPng(pageRef.current!, strokesRef.current, pinsRef.current, imageSizeRef.current, framesRef.current),
    [],
  )
  const hasContent = strokes.length > 0 || allPins.length > 0 || pastedImage !== null
  const hasStrokes = strokes.length > 0
  const { pinImages, imageCount } = imageIndexes(strokes, allPins)
  const pinImagesKey = pinImages.join()
  const pinsKey = JSON.stringify(allPins)
  useEffect(() => {
    if (!hasContent) {
      onExportChange?.(null)
      return
    }
    const current: Pin[] = JSON.parse(pinsKey)
    const images = pinImagesKey.split(',').map(Number)
    onExportChange?.({
      exportPng,
      pins: current.map((pin, index) => ({ ...pin, image: images[index] || 1 })),
      imageCount: Math.max(imageCount, pastedImage ? 1 : 0),
      hasStrokes,
      hasImage: pastedImage !== null,
      blackFrames: pastedImage === null && framesRef.current.some((frame) => !frame.canvas),
    })
  }, [hasContent, hasStrokes, pinsKey, pinImagesKey, imageCount, pastedImage, exportPng, onExportChange])
  useEffect(() => () => onExportChange?.(null), [onExportChange])
  const formRef = useRef<HTMLTextAreaElement>(null)
  const formBoxRef = useRef<HTMLDivElement>(null)
  const formOpen = pending !== null
  const pendingX = pending?.x
  const pendingY = pending?.y
  useEffect(() => {
    if (formOpen) formRef.current?.focus({ preventScroll: true })
  }, [formOpen])
  // The form is fixed above the reply dock, so scroll the pin clear of it
  useEffect(() => {
    const form = formBoxRef.current
    const pin = pageRef.current?.querySelector('[data-pending="true"]')
    if (!form || !pin) return
    const { top, bottom } = pin.getBoundingClientRect()
    const margin = 48
    if (top < margin || bottom + margin > form.getBoundingClientRect().top) window.scrollBy(0, top - margin)
  }, [pendingX, pendingY])
  const scrollTouches = useRef(new Map<number, number>())

  const point = (event: PointerEvent<SVGSVGElement>): Point => {
    const rect = event.currentTarget.getBoundingClientRect()
    return {
      x: Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width)),
      y: Math.max(0, Math.min(1, (event.clientY - rect.top) / rect.height)),
    }
  }
  const place = (event: MouseEvent<SVGSVGElement>) => {
    if (mode !== 'comment') return
    const rect = event.currentTarget.getBoundingClientRect()
    if (rect.width <= 0 || rect.height <= 0 || !ensureFrame()) return
    setPending({
      x: Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width)),
      y: Math.max(0, Math.min(1, (event.clientY - rect.top) / rect.height)),
      width: Math.round(rect.width),
      height: Math.round(rect.height),
    })
  }
  const addPin = () => {
    if (!pending || !pendingText.trim()) return
    setPins((current) => [...current, { ...pending, number: current.length + 1, text: pendingText.trim() }])
    setPending(null)
    setPendingText('')
  }
  const start = (event: PointerEvent<SVGSVGElement>) => {
    if (mode === 'comment') return
    if (event.pointerType === 'touch' && mode === 'pen') {
      if (activeStroke.current !== null) return
      scrollTouches.current.set(event.pointerId, event.clientY)
    } else if (activeStroke.current === null && (event.pointerType !== 'touch' || mode === 'finger')) {
      if (!ensureFrame()) return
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
  const errorRef = useRef<HTMLParagraphElement>(null)
  // A paste forwarded from the Reply box may fail while the paste field is off screen
  useEffect(() => {
    if (pasteError) errorRef.current?.scrollIntoView?.({ block: 'nearest' })
  }, [pasteError])
  const hasMarks = strokes.length > 0 || allPins.length > 0
  const clearMarks = () => {
    activeStroke.current = null
    setStrokes([])
    setPins([])
    setPending(null)
    setPendingText('')
  }
  // The marks belong to the video frame showing when the first one is placed. Marking
  // another frame starts over, so the image, its marks and the time in the reply agree.
  const ensureFrame = (): boolean => {
    const videos = Array.from(pageRef.current?.querySelectorAll('video') ?? [])
    const marked = strokesRef.current.length > 0 || pinsRef.current.length > 0
    const moved = videos.some((video, index) => framesRef.current[index]?.time !== video.currentTime)
    if (marked && moved) {
      if (!window.confirm('Marking a different video frame discards your current drawing and numbered comments. Continue?')) return false
      clearMarks()
    }
    if (!marked || moved) framesRef.current = captureVideoFrames(pageRef.current!)
    return true
  }
  const removeImage = () => {
    if (hasMarks && !window.confirm('Removing the image discards your current drawing and numbered comments. Continue?')) return
    setPastedImage(null)
    setImageSize(null)
    clearMarks()
  }
  const pasteImage = async (event: ClipboardEvent<HTMLTextAreaElement>) => {
    const item = Array.from(event.clipboardData.items).find((candidate) => candidate.type.startsWith('image/'))
    const file = item?.getAsFile() ?? Array.from(event.clipboardData.files).find((candidate) => candidate.type.startsWith('image/'))
    if (!file) return
    event.preventDefault()
    event.currentTarget.value = ''
    setPasteError(null)
    try {
      const data = await readPastedImage(file)
      const natural = await decodePastedImage(data)
      // Marks may have been added while the image was decoding
      if ((strokesRef.current.length > 0 || pinsRef.current.length > 0) && !window.confirm('Pasting an image discards your current drawing and numbered comments. Continue?')) return
      const width = Math.round(pageRef.current?.getBoundingClientRect().width || 0) || natural.width
      setImageSize({ width, height: Math.max(1, Math.round((width * natural.height) / natural.width)) })
      setPastedImage(data)
      clearMarks()
    } catch (failure) {
      setPasteError(failure instanceof Error ? failure.message : 'Could not read the pasted image.')
    }
  }

  return (
    <>
      <div className="drawing-controls" aria-label="Drawing controls">
        <Button aria-pressed={mode === 'read'} onClick={() => setMode('read')}>Read</Button>
        <Button aria-pressed={mode === 'pen'} disabled={markingDisabled} onClick={() => setMode('pen')}>Draw with pen</Button>
        <Button aria-pressed={mode === 'finger'} disabled={markingDisabled} onClick={() => setMode('finger')}>Draw with finger</Button>
        <Button aria-pressed={mode === 'comment'} disabled={markingDisabled} onClick={() => setMode('comment')}>Add numbered comment</Button>
        <Button
          disabled={strokes.length === 0}
          onClick={() => {
            activeStroke.current = null
            setStrokes((current) => current.slice(0, -1))
          }}
        >
          Undo stroke
        </Button>
        <Button disabled={pins.length === 0} onClick={() => setPins((current) => current.slice(0, -1))}>
          Undo comment
        </Button>
      </div>
      {pending && (
        <div className="pin-form" ref={formBoxRef} role="group" aria-label="New numbered comment">
          <label htmlFor="pin-comment-text">Comment {pins.length + 1}</label>
          <textarea
            id="pin-comment-text"
            ref={formRef}
            value={pendingText}
            onChange={(event) => setPendingText(event.target.value)}
          />
          <div className="pin-form-actions">
            <Button onClick={() => { setPending(null); setPendingText('') }}>Cancel</Button>
            <Button variant="primary" disabled={!pendingText.trim()} onClick={addPin}>Add comment</Button>
          </div>
        </div>
      )}
      <label className="drawing-paste-label" htmlFor="drawing-paste">
        {pastedImage ? 'Replace pasted image' : 'Paste a screenshot here'}
      </label>
      <textarea
        id="drawing-paste"
        className="drawing-paste-input"
        aria-label="Paste a screenshot"
        placeholder="Tap here, then paste an image"
        rows={1}
        onPaste={pasteImage}
      />
      {pastedImage && <Button className="drawing-remove-image" onClick={removeImage}>Remove pasted image</Button>}
      {pasteError && <p className="drawing-error" role="alert" ref={errorRef}>{pasteError}</p>}
      {(mode !== 'read' || hasContent) && (
        <p className="drawing-notice">
          Drawings and comments are temporary: leaving this page or changing history discards them. They are attached to your reply as an image.
        </p>
      )}
      <div className={`drawing-page${pastedImage ? ' drawing-page-image' : ''}`} ref={pageRef}>
        {pastedImage ? (
          <img className="pasted-image" src={pastedImage} alt="Pasted screenshot to annotate" />
        ) : children}
        <svg
          className={`drawing-layer${mode === 'read' ? ' drawing-layer-read' : mode === 'comment' ? ' drawing-layer-comment' : ''}`}
          aria-label="Drawing layer"
          viewBox="0 0 1000 1000"
          preserveAspectRatio="none"
          onClick={place}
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
        {[...pins, ...(pending ? [{ ...pending, number: pins.length + 1, text: '' }] : [])].map((pin) => (
          <span
            key={pin.number}
            className="drawing-pin"
            data-testid="drawing-pin"
            data-pending={pin.number === pins.length + 1 && pending !== null ? 'true' : undefined}
            style={{ left: `${pin.x * 100}%`, top: `${pin.y * 100}%` }}
          >
            {pin.number}
          </span>
        ))}
      </div>
    </>
  )
}
