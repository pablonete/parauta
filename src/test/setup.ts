import '@testing-library/jest-dom/vitest'
import { createElement, type ButtonHTMLAttributes, type ReactNode } from 'react'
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

  const Button = ({
    children,
    ...props
  }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: string }) => {
    const { variant, ...rest } = props
    return createElement('button', { ...rest, 'data-variant': variant }, children)
  }

  return {
    BaseStyles: Passthrough,
    ThemeProvider: Passthrough,
    Box,
    Button,
    Heading,
    Text,
  }
})
