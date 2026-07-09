// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import '@testing-library/jest-dom/vitest'
import ResultScreen from '../ResultScreen'
import { useOmni } from '../../state/useOmni'

beforeEach(() => {
  window.matchMedia = vi.fn().mockImplementation((query: string) => ({
    matches: false,
    media: query,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  })) as unknown as typeof window.matchMedia
  useOmni.getState().reset()
})

afterEach(() => {
  cleanup()
})

describe('ResultScreen', () => {
  it('renders nothing while phase is idle (no run started yet)', () => {
    const { container } = render(<ResultScreen />)
    expect(container).toBeEmptyDOMElement()
  })

  it('hosts the CodePanel once a run has started', () => {
    useOmni.getState().handleEvent({ type: 'code_delta', text: 'import scanpy as sc' })
    render(<ResultScreen />)
    expect(screen.getByRole('region', { name: 'Generated code' })).toBeInTheDocument()
    expect(screen.getByText('scanpy')).toBeInTheDocument()
  })

  it('shows a working headline mid-run and an answered headline once done', () => {
    useOmni.getState().handleEvent({ type: 'code_delta', text: 'x' })
    const { rerender } = render(<ResultScreen />)
    expect(screen.getByRole('heading')).toHaveTextContent('working on it')

    useOmni.getState().handleEvent({ type: 'done', attempts: 1 })
    rerender(<ResultScreen />)
    expect(screen.getByRole('heading')).toHaveTextContent('answered')
  })

  it('shows a failure headline once phase is failed', () => {
    useOmni.getState().handleEvent({ type: 'code_delta', text: 'x' })
    useOmni.getState().handleEvent({ type: 'failed', reason: 'dataset not found' })
    render(<ResultScreen />)
    expect(screen.getByRole('heading')).toHaveTextContent('could not finish')
  })
})
