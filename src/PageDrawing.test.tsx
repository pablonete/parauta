import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { ThemeProvider } from '@primer/react'
import { afterEach, expect, it, vi } from 'vitest'

afterEach(cleanup)
import PageDrawing from './PageDrawing'
import { exportDrawingPng } from './drawing-export'

vi.mock('./drawing-export', async (importActual) => ({
  ...(await importActual<typeof import('./drawing-export')>()),
  exportDrawingPng: vi.fn(async () => ['cG5n']),
}))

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
  const onExportChange = vi.fn()
  render(<ThemeProvider><PageDrawing onExportChange={onExportChange}>Page text</PageDrawing></ThemeProvider>)
  expect(onExportChange).toHaveBeenLastCalledWith(null)
  await userEvent.click(screen.getByRole('button', { name: 'Draw with pen' }))
  const layer = screen.getByLabelText('Drawing layer')
  vi.spyOn(layer, 'getBoundingClientRect').mockReturnValue({
    left: 0, top: 0, width: 100, height: 100, right: 100, bottom: 100, x: 0, y: 0,
    toJSON: () => ({}),
  })
  fireEvent.pointerDown(layer, { pointerId: 1, pointerType: 'pen', clientX: 10, clientY: 10 })
  fireEvent.pointerMove(layer, { pointerId: 1, pointerType: 'pen', clientX: 50, clientY: 50 })
  fireEvent.pointerUp(layer, { pointerId: 1, pointerType: 'pen' })
  const { exportPng } = onExportChange.mock.lastCall![0] as { exportPng: () => Promise<string[]> }
  expect(await exportPng()).toEqual(['cG5n'])
  expect(vi.mocked(exportDrawingPng).mock.lastCall![1]).toMatchObject([{ width: 100, height: 100 }])
  await userEvent.click(screen.getByRole('button', { name: 'Undo stroke' }))
  expect(onExportChange).toHaveBeenLastCalledWith(null)
})

it('remembers the layout size each stroke was drawn at, so rotating does not move marks', async () => {
  const onExportChange = vi.fn()
  render(<ThemeProvider><PageDrawing onExportChange={onExportChange}>Page text</PageDrawing></ThemeProvider>)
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
  await (onExportChange.mock.lastCall![0] as { exportPng: () => Promise<string[]> }).exportPng()
  expect(vi.mocked(exportDrawingPng).mock.lastCall![1]).toMatchObject([
    { width: 300, height: 500 },
    { width: 700, height: 200 },
  ])
})

it('pins numbered comments on the image and reports them with their positions', async () => {
  const onExportChange = vi.fn()
  render(<ThemeProvider><PageDrawing onExportChange={onExportChange}>Page text</PageDrawing></ThemeProvider>)
  await userEvent.click(screen.getByRole('button', { name: 'Add numbered comment' }))
  const layer = screen.getByLabelText('Drawing layer')
  vi.spyOn(layer, 'getBoundingClientRect').mockReturnValue({
    left: 0, top: 0, width: 200, height: 100, right: 200, bottom: 100, x: 0, y: 0,
    toJSON: () => ({}),
  })
  fireEvent.click(layer, { clientX: 50, clientY: 25 })
  await userEvent.type(screen.getByLabelText('Comment 1'), 'Water here')
  await userEvent.click(screen.getByRole('button', { name: 'Add comment' }))
  fireEvent.click(layer, { clientX: 100, clientY: 50 })
  await userEvent.type(screen.getByLabelText('Comment 2'), 'And here')
  await userEvent.click(screen.getByRole('button', { name: 'Add comment' }))
  expect(screen.getAllByTestId('drawing-pin').map((pin) => pin.textContent)).toEqual(['1', '2'])
  expect(onExportChange).toHaveBeenLastCalledWith(
    expect.objectContaining({
      pins: [
        expect.objectContaining({ number: 1, text: 'Water here', x: 0.25, y: 0.25 }),
        expect.objectContaining({ number: 2, text: 'And here', x: 0.5, y: 0.5 }),
      ],
    }),
  )
  await userEvent.click(screen.getByRole('button', { name: 'Undo comment' }))
  expect(screen.getAllByTestId('drawing-pin')).toHaveLength(1)
})

it('keeps typed comment text when the image is tapped again and includes an unadded comment in the export', async () => {
  const onExportChange = vi.fn()
  render(<ThemeProvider><PageDrawing onExportChange={onExportChange}>Page text</PageDrawing></ThemeProvider>)
  await userEvent.click(screen.getByRole('button', { name: 'Add numbered comment' }))
  const layer = screen.getByLabelText('Drawing layer')
  vi.spyOn(layer, 'getBoundingClientRect').mockReturnValue({
    left: 0, top: 0, width: 200, height: 100, right: 200, bottom: 100, x: 0, y: 0,
    toJSON: () => ({}),
  })
  fireEvent.click(layer, { clientX: 50, clientY: 25 })
  await userEvent.type(screen.getByLabelText('Comment 1'), 'Water here')
  fireEvent.click(layer, { clientX: 100, clientY: 50 })
  expect(screen.getByLabelText('Comment 1')).toHaveValue('Water here')
  expect(onExportChange).toHaveBeenLastCalledWith(
    expect.objectContaining({
      pins: [expect.objectContaining({ number: 1, text: 'Water here', x: 0.5, y: 0.5 })],
    }),
  )
})
