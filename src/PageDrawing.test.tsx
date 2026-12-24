import { fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { ThemeProvider } from '@primer/react'
import { expect, it, vi } from 'vitest'
import PageDrawing from './PageDrawing'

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
