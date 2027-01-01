// Points are fractions of the drawing layer, which had this size in pixels.
export type Stroke = { width: number; height: number; points: { x: number; y: number }[] }

// A numbered comment pinned on the drawing, positioned like a stroke point.
export type Pin = { number: number; text: string; x: number; y: number; width: number; height: number }

export const PIN_RADIUS = 11
const PIN_COLOR = '#0969da'
const STROKE_COLOR = '#cf222e'
const STROKE_WIDTH = 3
const MAX_IMAGES = 10
const MAX_SIDE = 8000
const MAX_PIXELS = 24_000_000
const MAX_CHARACTERS = 50_000
// Taller selections keep their top part, so the text stays legible.
const MAX_REGION_HEIGHT = 1600

type TextRegion = {
  x: number
  y: number
  width: number
  height: number
  highlights: { x: number; y: number; width: number; height: number }[]
}

const MAX_PNG_BYTES = 9 * 1024 * 1024
// Base64 inflates by a third, and the server accepts 20 MB requests
const MAX_TOTAL_PNG_BYTES = 14 * 1024 * 1024
export const MAX_PASTED_PIXELS = 50_000_000

// Decodes a pasted image up front, so a corrupt one is rejected before it replaces anything.
export async function decodePastedImage(source: string): Promise<{ width: number; height: number }> {
  const image = new Image()
  image.src = source
  try {
    await image.decode()
  } catch {
    throw new Error('The pasted image could not be read. Try another image.')
  }
  const { naturalWidth: width, naturalHeight: height } = image
  if (width <= 0 || height <= 0) throw new Error('The pasted image could not be read. Try another image.')
  if (width * height > MAX_PASTED_PIXELS) throw new Error('The pasted image has too many pixels. Paste a smaller one.')
  return { width, height }
}

// Encodes the canvas, shrinking it until the PNG fits what the server accepts.
async function encodePng(source: HTMLCanvasElement, maxBytes: number): Promise<Blob> {
  let canvas = source
  for (;;) {
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'))
    if (!blob) throw new Error('Could not export the drawing.')
    if (blob.size <= maxBytes || canvas.width <= 64) return blob
    const smaller = document.createElement('canvas')
    smaller.width = Math.max(1, Math.round(canvas.width * 0.7))
    smaller.height = Math.max(1, Math.round(canvas.height * 0.7))
    smaller.getContext('2d')!.drawImage(canvas, 0, 0, smaller.width, smaller.height)
    canvas = smaller
  }
}

// Draws the visible text of `page` with the browser's own line layout, by
// reading each character's rectangle, so the image matches what was on screen.
function paintText(context: CanvasRenderingContext2D, page: HTMLElement, origin: DOMRect, vertical?: { top: number; bottom: number }) {
  const walker = document.createTreeWalker(page, NodeFilter.SHOW_TEXT)
  const range = document.createRange()
  let characters = 0
  for (let node = walker.nextNode(); node && characters < MAX_CHARACTERS; node = walker.nextNode()) {
    const text = node.textContent ?? ''
    const parent = node.parentElement
    if (!parent || !text.trim()) continue
    // Collapsed disclosure content is not visible, so it must not be painted.
    if (parent.closest('details:not([open])') && !parent.closest('summary')) continue
    if (vertical) {
      range.selectNodeContents(node)
      const box = range.getBoundingClientRect()
      if (box.bottom - origin.top < vertical.top || box.top - origin.top > vertical.bottom) continue
    }
    const style = getComputedStyle(parent)
    context.font = `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`
    context.fillStyle = style.color
    context.textBaseline = 'top'
    let run = ''
    let runLeft = 0
    let runTop = 0
    const flush = () => {
      if (run) context.fillText(run, runLeft - origin.left, runTop - origin.top)
      run = ''
    }
    for (let index = 0; index < text.length; index++) {
      range.setStart(node, index)
      range.setEnd(node, index + 1)
      const rect = range.getClientRects()[0]
      characters++
      if (!rect || rect.width === 0) continue
      if (run && Math.abs(rect.top - runTop) > 1) flush()
      if (!run) {
        runLeft = rect.left
        runTop = rect.top
      }
      run += text[index]
    }
    flush()
  }
}

// The frame a video showed when it was marked. `canvas` is null when the frame was not
// available, or the browser refuses to expose it (no CORS) and would taint the export.
export type VideoFrame = { time: number; canvas: HTMLCanvasElement | null }

export function captureVideoFrames(page: HTMLElement): VideoFrame[] {
  return Array.from(page.querySelectorAll('video'), (video) => {
    const frame: VideoFrame = { time: video.currentTime, canvas: null }
    if (video.readyState < 2 || !video.videoWidth || !video.videoHeight) return frame
    try {
      const canvas = document.createElement('canvas')
      canvas.width = video.videoWidth
      canvas.height = video.videoHeight
      const context = canvas.getContext('2d')!
      context.drawImage(video, 0, 0)
      context.getImageData(0, 0, 1, 1)
      frame.canvas = canvas
    } catch {
      // Tainted: keep the black player.
    }
    return frame
  })
}

// Paints each player's box and its captured frame, fitted like the video element does.
function paintVideos(context: CanvasRenderingContext2D, copy: HTMLElement, frames: VideoFrame[]) {
  const origin = copy.getBoundingClientRect()
  copy.querySelectorAll('video').forEach((shell, index) => {
    const rect = shell.getBoundingClientRect()
    if (rect.width <= 0 || rect.height <= 0) return
    const left = rect.left - origin.left
    const top = rect.top - origin.top
    context.fillStyle = '#000000'
    context.fillRect(left, top, rect.width, rect.height)
    const frame = frames[index]?.canvas
    if (!frame) return
    const fit = Math.min(rect.width / frame.width, rect.height / frame.height)
    const width = frame.width * fit
    const height = frame.height * fit
    context.drawImage(frame, left + (rect.width - width) / 2, top + (rect.height - height) / 2, width, height)
  })
}

// Lays the page out at `width` in an off-screen copy, so text is where it was
// when the strokes were drawn even if the screen was rotated or resized since.
async function renderLayout(
  page: HTMLElement,
  width: number,
  height: number,
  strokes: Stroke[],
  pins: Pin[],
  maxBytes: number,
  frames: VideoFrame[],
  region?: TextRegion,
): Promise<string> {
  const host = document.createElement('div')
  host.style.cssText = `position:absolute;left:-100000px;top:0;visibility:hidden;pointer-events:none;width:${width}px`
  const copy = page.cloneNode(true) as HTMLElement
  copy.querySelectorAll('.drawing-pin').forEach((element) => element.remove())
  // The copy only measures layout; it must not download media again.
  copy.querySelectorAll('video, iframe').forEach((element) => element.removeAttribute('src'))
  copy.querySelectorAll('svg, [id]').forEach((element) => element.removeAttribute('id'))
  host.append(copy)
  page.parentElement!.append(host)
  const canvas = document.createElement('canvas')
  // A selection screenshot renders only its region, so a long page doesn't
  // shrink the text.
  const outWidth = region?.width ?? width
  const outHeight = region?.height ?? height
  const scale = Math.min(
    window.devicePixelRatio || 1,
    2,
    MAX_SIDE / Math.max(outWidth, outHeight),
    Math.sqrt(MAX_PIXELS / (outWidth * outHeight)),
  )
  canvas.width = Math.max(1, Math.round(outWidth * scale))
  canvas.height = Math.max(1, Math.round(outHeight * scale))
  const context = canvas.getContext('2d')
  if (!context) throw new Error('Could not export the drawing.')
  context.scale(scale, scale)
  context.fillStyle = '#ffffff'
  context.fillRect(0, 0, outWidth, outHeight)
  if (region) context.translate(-region.x, -region.y)
  if (region) {
    context.fillStyle = 'rgba(255, 213, 79, 0.45)'
    for (const highlight of region.highlights) {
      context.fillRect(highlight.x, highlight.y, highlight.width, highlight.height)
    }
  }
  try {
    const images = Array.from(copy.querySelectorAll<HTMLImageElement>('.pasted-image'))
    if (images.length > 0) {
      const origin = copy.getBoundingClientRect()
      for (const image of images) {
        await image.decode()
        const rect = image.getBoundingClientRect()
        context.drawImage(image, rect.left - origin.left, rect.top - origin.top, rect.width, rect.height)
      }
    } else {
      paintVideos(context, copy, frames)
      paintText(
        context,
        copy,
        copy.getBoundingClientRect(),
        region && { top: region.y, bottom: region.y + region.height },
      )
    }
  } finally {
    host.remove()
  }
  context.strokeStyle = STROKE_COLOR
  context.lineWidth = STROKE_WIDTH
  context.lineCap = 'round'
  context.lineJoin = 'round'
  for (const { points } of strokes) {
    context.beginPath()
    points.forEach(({ x, y }, index) => {
      if (index === 0) context.moveTo(x * width, y * height)
      else context.lineTo(x * width, y * height)
    })
    if (points.length === 1) context.lineTo(points[0].x * width + 0.01, points[0].y * height)
    context.stroke()
  }
  context.font = 'bold 13px sans-serif'
  context.textAlign = 'center'
  context.textBaseline = 'middle'
  for (const pin of pins) {
    context.beginPath()
    context.arc(pin.x * width, pin.y * height, PIN_RADIUS, 0, Math.PI * 2)
    context.fillStyle = PIN_COLOR
    context.fill()
    context.lineWidth = 2
    context.strokeStyle = '#ffffff'
    context.stroke()
    context.fillStyle = '#ffffff'
    context.fillText(String(pin.number), pin.x * width, pin.y * height + 1)
  }
  const blob = await encodePng(canvas, maxBytes)
  const bytes = new Uint8Array(await blob.arrayBuffer())
  let binary = ''
  for (let index = 0; index < bytes.length; index += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(index, index + 0x8000))
  }
  return btoa(binary)
}

export function exportTextSelectionPng(page: HTMLElement, range: Range): Promise<string> {
  if (!page.contains(range.commonAncestorContainer)) {
    throw new Error('The selected text is no longer on this page.')
  }
  const pageRect = page.getBoundingClientRect()
  const rects = Array.from(range.getClientRects()).filter((rect) => rect.width > 0 && rect.height > 0)
  if (pageRect.width <= 0 || pageRect.height <= 0 || rects.length === 0) {
    throw new Error('Could not capture the selected text.')
  }
  const bounds = rects.reduce(
    (current, rect) => ({
      left: Math.min(current.left, rect.left),
      top: Math.min(current.top, rect.top),
      right: Math.max(current.right, rect.right),
      bottom: Math.max(current.bottom, rect.bottom),
    }),
    { left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity },
  )
  const padding = 12
  const x = Math.max(0, bounds.left - pageRect.left - padding)
  const y = Math.max(0, bounds.top - pageRect.top - padding)
  const right = Math.min(pageRect.width, bounds.right - pageRect.left + padding)
  const bottom = Math.min(pageRect.height, bounds.bottom - pageRect.top + padding, y + MAX_REGION_HEIGHT)
  if (right <= x || bottom <= y) throw new Error('Could not capture the selected text.')
  return renderLayout(page, pageRect.width, pageRect.height, [], [], MAX_PNG_BYTES, captureVideoFrames(page), {
    x,
    y,
    width: right - x,
    height: bottom - y,
    highlights: rects.map((rect) => ({
      x: rect.left - pageRect.left,
      y: rect.top - pageRect.top,
      width: rect.width,
      height: rect.height,
    })),
  })
}

// Which exported image (1-based) each pin lands in, in the order exportDrawingPng
// produces them: strokes' layouts first, then layouts only pins have.
export function imageIndexes(strokes: Stroke[], pins: Pin[]): { pinImages: number[]; imageCount: number } {
  const keys: string[] = []
  const indexOf = ({ width, height }: { width: number; height: number }) => {
    const key = `${width}x${height}`
    if (!keys.includes(key)) keys.push(key)
    return keys.indexOf(key) + 1
  }
  strokes.forEach(indexOf)
  return { pinImages: pins.map(indexOf), imageCount: keys.length }
}

// Returns base64 PNGs of the page text with the strokes and numbered pins on top. Each stroke
// keeps the layout size it was drawn at, and strokes drawn at different sizes
// (before and after rotating or resizing) go into separate images, each laid
// out at its own size, so every mark stays on the text it was drawn on.
export async function exportDrawingPng(
  page: HTMLElement,
  strokes: Stroke[],
  pins: Pin[] = [],
  pastedImageSize: { width: number; height: number } | null = null,
  frames: VideoFrame[] = [],
): Promise<string[]> {
  const layouts = new Map<string, { width: number; height: number; strokes: Stroke[]; pins: Pin[] }>()
  const layoutFor = ({ width, height }: { width: number; height: number }) => {
    const key = `${width}x${height}`
    if (!layouts.has(key)) layouts.set(key, { width, height, strokes: [], pins: [] })
    return layouts.get(key)!
  }
  for (const stroke of strokes) layoutFor(stroke).strokes.push(stroke)
  for (const pin of pins) layoutFor(pin).pins.push(pin)
  // Fixed when the image was pasted, so a retry after rotating exports the same PNG
  if (pastedImageSize && layouts.size === 0) layoutFor(pastedImageSize)
  if (layouts.size > MAX_IMAGES) {
    throw new Error('The drawing spans too many screen sizes to attach. Undo some strokes or draw again without resizing.')
  }
  const images: string[] = []
  for (const group of layouts.values()) {
    if (group.width <= 0 || group.height <= 0) throw new Error('Could not export the drawing.')
    images.push(await renderLayout(page, group.width, group.height, group.strokes, group.pins, Math.min(MAX_PNG_BYTES, Math.floor(MAX_TOTAL_PNG_BYTES / layouts.size)), frames))
  }
  return images
}
