// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import '@testing-library/jest-dom/vitest'
import FigureView from '../FigureView'

function stubMatchMedia(reduced: boolean) {
  window.matchMedia = vi.fn().mockImplementation((query: string) => ({
    matches: query.includes('reduce') && reduced,
    media: query,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  })) as unknown as typeof window.matchMedia
}

beforeEach(() => {
  stubMatchMedia(false)
})

afterEach(() => {
  cleanup()
})

describe('FigureView', () => {
  it('renders an img sourced from the decoded PNG data URI', () => {
    render(<FigureView figureB64="abc123" />)
    const img = screen.getByRole('img')
    expect(img).toHaveAttribute('src', 'data:image/png;base64,abc123')
  })

  it('has alt text describing it as the computed figure by default', () => {
    render(<FigureView figureB64="abc123" />)
    expect(screen.getByAltText(/computed figure/i)).toBeInTheDocument()
  })

  it('accepts an overridden alt (e.g. for the control panel reuse)', () => {
    render(<FigureView figureB64="abc123" alt="Null distribution histogram" />)
    expect(screen.getByAltText('Null distribution histogram')).toBeInTheDocument()
  })

  it('renders a working download affordance pointing at the same PNG data URI', () => {
    render(<FigureView figureB64="abc123" filename="my-figure.png" />)
    const link = screen.getByRole('link', { name: /download/i })
    expect(link).toHaveAttribute('href', 'data:image/png;base64,abc123')
    expect(link).toHaveAttribute('download', 'my-figure.png')
  })

  it('applies the fade+rise reveal animation class by default (motion allowed)', () => {
    const { container } = render(<FigureView figureB64="abc123" />)
    expect(container.querySelector('.animate-enter')).toBeInTheDocument()
  })

  it('disables the tween under prefers-reduced-motion (snaps instead)', () => {
    stubMatchMedia(true)
    const { container } = render(<FigureView figureB64="abc123" />)
    expect(container.querySelector('.animate-enter')).not.toBeInTheDocument()
  })
})
