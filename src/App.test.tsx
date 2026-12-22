import { render, screen } from '@testing-library/react'
import { ThemeProvider } from '@primer/react'
import { describe, expect, it } from 'vitest'
import App from './App'

describe('App', () => {
  it('renders the Parauta welcome', () => {
    render(
      <ThemeProvider colorMode="light">
        <App />
      </ThemeProvider>,
    )

    expect(screen.getByRole('heading', { name: 'Parauta' })).toBeInTheDocument()
    expect(screen.getByText('A notebook for every GitHub issue.')).toBeInTheDocument()
  })
})
