export type Stroke = { x: number; y: number }[]

const STROKE_COLOR = '#cf222e'
const STROKE_WIDTH = 3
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

// Returns the page text with the strokes on top as a base64 PNG. Strokes are
// fractions of the drawing layer, so the image has the layer's current size.
export async function exportDrawingPng(page: HTMLElement, layer: Element, strokes: Stroke[]): Promise<string> {
  const layerRect = layer.getBoundingClientRect()
  const { width, height } = layerRect
  if (width <= 0 || height <= 0) throw new Error('Could not export the drawing.')
  const scale = Math.min(
    window.devicePixelRatio || 1,
    2,
    MAX_SIDE / Math.max(width, height),
    Math.sqrt(MAX_PIXELS / (width * height)),
  )
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(width * scale))
  canvas.height = Math.max(1, Math.round(height * scale))
  const context = canvas.getContext('2d')
  if (!context) throw new Error('Could not export the drawing.')
  context.scale(scale, scale)
  context.fillStyle = '#ffffff'
  context.fillRect(0, 0, width, height)
  paintText(context, page, layerRect)
  context.strokeStyle = STROKE_COLOR
  context.lineWidth = STROKE_WIDTH
  context.lineCap = 'round'
  context.lineJoin = 'round'
  for (const stroke of strokes) {
    context.beginPath()
    stroke.forEach(({ x, y }, index) => {
      if (index === 0) context.moveTo(x * width, y * height)
      else context.lineTo(x * width, y * height)
    })
    if (stroke.length === 1) context.lineTo(stroke[0].x * width + 0.01, stroke[0].y * height)
    context.stroke()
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
