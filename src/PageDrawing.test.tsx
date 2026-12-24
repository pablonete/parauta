import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { ThemeProvider } from '@primer/react'
import { afterEach, expect, it, vi } from 'vitest'

afterEach(cleanup)
import PageDrawing from './PageDrawing'
import { exportDrawingPng } from './drawing-export'

vi.mock('./drawing-export', () => ({ exportDrawingPng: vi.fn(async () => ['cG5n']) }))

it('draws with a pen while finger gestures scroll, and can undo the stroke', async () => {
  const scrollBy = vi.spyOn(window, 'scrollBy').mockImplementation(() => {})
  render(<ThemeProvider><PageDrawing>Page text</PageDrawing></ThemeProvider>)
  await userEvent.click(screen.getByRole('button', { name: 'Draw with pen' }))
  const layer = screen.getByLabelText('Drawing layer')
  vi.spyOn(layer, 'getBoundingClientRect').mockReturnValue({
    left: 0, top: 0, width: 100, height: 100, right: 100, bottom: 100, x: 0, y: 0,
    toJSON: () => ({}),
  })
  fireEvent.pointerDown(layer, { pointerId: 1, pointerType: 'pen', clientX: 10, clientY: 10 })
  fireEvent.pointerMove(layer, { pointerId: 1, pointerType: 'pen', clientX: 50, clientY: 50 })
  fireEvent.pointerUp(layer, { pointerId: 1, pointerType: 'pen' })
  expect(layer.querySelectorAll('polyline')).toHaveLength(1)
  fireEvent.pointerDown(layer, { pointerId: 2, pointerType: 'touch', clientY: 50 })
  fireEvent.pointerMove(layer, { pointerId: 2, pointerType: 'touch', clientY: 20 })
  fireEvent.pointerUp(layer, { pointerId: 2, pointerType: 'touch' })
  expect(scrollBy).toHaveBeenCalledWith(0, 30)
  expect(layer.querySelectorAll('polyline')).toHaveLength(1)
  await userEvent.click(screen.getByRole('button', { name: 'Undo stroke' }))
  expect(layer.querySelectorAll('polyline')).toHaveLength(0)
  scrollBy.mockRestore()
})

function setup() {
  const scrollBy = vi.spyOn(window, 'scrollBy').mockImplementation(() => {})
  render(<ThemeProvider><PageDrawing>Page text</PageDrawing></ThemeProvider>)
  const layer = screen.getByLabelText('Drawing layer')
  vi.spyOn(layer, 'getBoundingClientRect').mockReturnValue({
    left: 0, top: 0, width: 100, height: 100, right: 100, bottom: 100, x: 0, y: 0,
    toJSON: () => ({}),
  })
  return { scrollBy, layer }
}

it('ignores a resting palm while the pen draws', async () => {
  const { scrollBy, layer } = setup()
  await userEvent.click(screen.getByRole('button', { name: 'Draw with pen' }))
  fireEvent.pointerDown(layer, { pointerId: 2, pointerType: 'touch', clientY: 50 })
  fireEvent.pointerDown(layer, { pointerId: 1, pointerType: 'pen', clientX: 10, clientY: 10 })
  fireEvent.pointerMove(layer, { pointerId: 2, pointerType: 'touch', clientY: 20 })
  fireEvent.pointerDown(layer, { pointerId: 3, pointerType: 'touch', clientY: 50 })
  fireEvent.pointerMove(layer, { pointerId: 3, pointerType: 'touch', clientY: 20 })
  expect(scrollBy).not.toHaveBeenCalled()
  scrollBy.mockRestore()
})

it('scrolls at finger speed with two touches', async () => {
  const { scrollBy, layer } = setup()
  await userEvent.click(screen.getByRole('button', { name: 'Draw with pen' }))
  fireEvent.pointerDown(layer, { pointerId: 1, pointerType: 'touch', clientY: 50 })
  fireEvent.pointerDown(layer, { pointerId: 2, pointerType: 'touch', clientY: 60 })
  fireEvent.pointerMove(layer, { pointerId: 1, pointerType: 'touch', clientY: 10 })
  fireEvent.pointerMove(layer, { pointerId: 2, pointerType: 'touch', clientY: 20 })
  expect(scrollBy).toHaveBeenCalledTimes(1)
  expect(scrollBy).toHaveBeenCalledWith(0, 40)
  scrollBy.mockRestore()
})

it('does not append to the previous stroke after undo during a stroke', async () => {
  const { scrollBy, layer } = setup()
  await userEvent.click(screen.getByRole('button', { name: 'Draw with pen' }))
  for (const id of [1, 2]) {
    fireEvent.pointerDown(layer, { pointerId: id, pointerType: 'pen', clientX: 10, clientY: 10 })
    if (id === 1) fireEvent.pointerUp(layer, { pointerId: 1, pointerType: 'pen' })
  }
  await userEvent.click(screen.getByRole('button', { name: 'Undo stroke' }))
  fireEvent.pointerMove(layer, { pointerId: 2, pointerType: 'pen', clientX: 90, clientY: 90 })
  expect(layer.querySelector('polyline')?.getAttribute('points')).toBe('100,100 100,100')
  scrollBy.mockRestore()
})

it('offers the drawing for export only while it has strokes', async () => {
  const onDrawingChange = vi.fn()
  render(<ThemeProvider><PageDrawing onDrawingChange={onDrawingChange}>Page text</PageDrawing></ThemeProvider>)
  expect(onDrawingChange).toHaveBeenLastCalledWith(null)
  await userEvent.click(screen.getByRole('button', { name: 'Draw with pen' }))
  const layer = screen.getByLabelText('Drawing layer')
  vi.spyOn(layer, 'getBoundingClientRect').mockReturnValue({
    left: 0, top: 0, width: 100, height: 100, right: 100, bottom: 100, x: 0, y: 0,
    toJSON: () => ({}),
  })
  fireEvent.pointerDown(layer, { pointerId: 1, pointerType: 'pen', clientX: 10, clientY: 10 })
  fireEvent.pointerMove(layer, { pointerId: 1, pointerType: 'pen', clientX: 50, clientY: 50 })
  fireEvent.pointerUp(layer, { pointerId: 1, pointerType: 'pen' })
  const drawing = onDrawingChange.mock.lastCall![0] as { exportPng: () => Promise<string[]> }
  expect(await drawing.exportPng()).toEqual(['cG5n'])
  expect(vi.mocked(exportDrawingPng).mock.lastCall![1]).toMatchObject([{ width: 100, height: 100 }])
  await userEvent.click(screen.getByRole('button', { name: 'Undo stroke' }))
  expect(onDrawingChange).toHaveBeenLastCalledWith(null)
})

it('remembers the layout size each stroke was drawn at, so rotating does not move marks', async () => {
  const onDrawingChange = vi.fn()
  render(<ThemeProvider><PageDrawing onDrawingChange={onDrawingChange}>Page text</PageDrawing></ThemeProvider>)
  await userEvent.click(screen.getByRole('button', { name: 'Draw with pen' }))
  const layer = screen.getByLabelText('Drawing layer')
  const size = (width: number, height: number) =>
    vi.spyOn(layer, 'getBoundingClientRect').mockReturnValue({
      left: 0, top: 0, width, height, right: width, bottom: height, x: 0, y: 0, toJSON: () => ({}),
    })
  const draw = (id: number) => {
    fireEvent.pointerDown(layer, { pointerId: id, pointerType: 'pen', clientX: 10, clientY: 10 })
    fireEvent.pointerUp(layer, { pointerId: id, pointerType: 'pen' })
  }
  size(300, 500)
  draw(1)
  size(700, 200)
  draw(2)
  await (onDrawingChange.mock.lastCall![0] as { exportPng: () => Promise<string[]> }).exportPng()
  expect(vi.mocked(exportDrawingPng).mock.lastCall![1]).toMatchObject([
    { width: 300, height: 500 },
    { width: 700, height: 200 },
  ])
})

it('pins numbered comments to the page and includes their text and position in the drawing', async () => {
  const onDrawingChange = vi.fn()
  render(<ThemeProvider><PageDrawing onDrawingChange={onDrawingChange}>Page text</PageDrawing></ThemeProvider>)
  const drawingLayer = screen.getByLabelText('Drawing layer')
  const bounds = {
    left: 0, top: 0, width: 100, height: 100, right: 100, bottom: 100, x: 0, y: 0, toJSON: () => ({}),
  }
  vi.spyOn(drawingLayer, 'getBoundingClientRect').mockReturnValue(bounds)
  vi.spyOn(drawingLayer.parentElement!, 'getBoundingClientRect').mockReturnValue(bounds)
  await userEvent.click(screen.getByRole('button', { name: 'Add numbered comment' }))
  fireEvent.pointerDown(drawingLayer, { pointerId: 1, pointerType: 'mouse', clientX: 25, clientY: 75 })
  await userEvent.type(screen.getByRole('textbox', { name: 'Comment 1' }), 'Fix this part.')
  await userEvent.click(screen.getByRole('button', { name: 'Add comment' }))

  expect(screen.getByLabelText('Comment 1')).toHaveTextContent('1')
  expect(screen.getByRole('list', { name: 'Numbered drawing comments' })).toHaveTextContent(
    '(25% from left, 75% from top) Fix this part.',
  )
  const drawing = onDrawingChange.mock.lastCall![0] as {
    exportPng: () => Promise<string[]>
    comments: { number: number; text: string; x: number; y: number; width: number; height: number }[]
  }
  await drawing.exportPng()
  expect(vi.mocked(exportDrawingPng).mock.lastCall![2]).toMatchObject([
    { number: 1, text: 'Fix this part.', x: 0.25, y: 0.75, width: 100, height: 100 },
  ])
})
