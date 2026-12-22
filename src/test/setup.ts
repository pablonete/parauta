import '@testing-library/jest-dom/vitest'
import { createElement, type ReactNode } from 'react'
import { vi } from 'vitest'

vi.mock('@primer/react', () => {
  const Passthrough = ({ children }: { children?: ReactNode }) =>
    createElement('div', null, children)

  const Box = ({
    as = 'div',
    children,
  }: {
    as?: string
    children?: ReactNode
  }) => createElement(as, null, children)

  const Heading = ({
    as = 'h2',
    children,
  }: {
    as?: string
    children?: ReactNode
  }) => createElement(as, null, children)

  const Text = ({
    as = 'span',
    children,
  }: {
    as?: string
    children?: ReactNode
  }) => createElement(as, null, children)

  const Button = ({ children }: { children?: ReactNode }) =>
    createElement('button', null, children)

  return {
    BaseStyles: Passthrough,
    ThemeProvider: Passthrough,
    Box,
    Button,
    Heading,
    Text,
  }
})
