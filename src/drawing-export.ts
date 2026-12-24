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

// Draws the visible text of `page` with the browser's own line layout, by
// reading each character's rectangle, so the image matches what was on screen.
function paintText(context: CanvasRenderingContext2D, page: HTMLElement, origin: DOMRect) {
  const walker = document.createTreeWalker(page, NodeFilter.SHOW_TEXT)
  const range = document.createRange()
  let characters = 0
  for (let node = walker.nextNode(); node && characters < MAX_CHARACTERS; node = walker.nextNode()) {
    const text = node.textContent ?? ''
    const parent = node.parentElement
    if (!parent || !text.trim()) continue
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

// Lays the page out at `width` in an off-screen copy, so text is where it was
// when the strokes were drawn even if the screen was rotated or resized since.
async function renderLayout(page: HTMLElement, width: number, height: number, strokes: Stroke[], pins: Pin[]): Promise<string> {
  const host = document.createElement('div')
  host.style.cssText = `position:absolute;left:-100000px;top:0;visibility:hidden;pointer-events:none;width:${width}px`
  const copy = page.cloneNode(true) as HTMLElement
  copy.querySelectorAll('.drawing-pin').forEach((element) => element.remove())
  copy.querySelectorAll('svg, [id]').forEach((element) => element.removeAttribute('id'))
  host.append(copy)
  page.parentElement!.append(host)
  const canvas = document.createElement('canvas')
  const scale = Math.min(
    window.devicePixelRatio || 1,
    2,
    MAX_SIDE / Math.max(width, height),
    Math.sqrt(MAX_PIXELS / (width * height)),
  )
  canvas.width = Math.max(1, Math.round(width * scale))
  canvas.height = Math.max(1, Math.round(height * scale))
  const context = canvas.getContext('2d')
  if (!context) throw new Error('Could not export the drawing.')
  context.scale(scale, scale)
  context.fillStyle = '#ffffff'
  context.fillRect(0, 0, width, height)
  try {
    paintText(context, copy, copy.getBoundingClientRect())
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
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'))
  if (!blob) throw new Error('Could not export the drawing.')
  const bytes = new Uint8Array(await blob.arrayBuffer())
  let binary = ''
  for (let index = 0; index < bytes.length; index += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(index, index + 0x8000))
  }
  return btoa(binary)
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
export async function exportDrawingPng(page: HTMLElement, strokes: Stroke[], pins: Pin[] = []): Promise<string[]> {
  const layouts = new Map<string, { width: number; height: number; strokes: Stroke[]; pins: Pin[] }>()
  const layoutFor = ({ width, height }: { width: number; height: number }) => {
    const key = `${width}x${height}`
    if (!layouts.has(key)) layouts.set(key, { width, height, strokes: [], pins: [] })
    return layouts.get(key)!
  }
  for (const stroke of strokes) layoutFor(stroke).strokes.push(stroke)
  for (const pin of pins) layoutFor(pin).pins.push(pin)
  if (layouts.size > MAX_IMAGES) {
    throw new Error('The drawing spans too many screen sizes to attach. Undo some strokes or draw again without resizing.')
  }
  const images: string[] = []
  for (const group of layouts.values()) {
    if (group.width <= 0 || group.height <= 0) throw new Error('Could not export the drawing.')
    images.push(await renderLayout(page, group.width, group.height, group.strokes, group.pins))
  }
  return images
}
