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

  it('renders the figure, stats, interpretation, and control panel once a full run has populated them', () => {
    useOmni.getState().handleEvent({ type: 'code_done', attempt: 1, code: 'x = 1' })
    useOmni.getState().handleEvent({ type: 'run_start', attempt: 1 })
    useOmni.getState().handleEvent({ type: 'result', result: { mean: 1.5 } })
    useOmni.getState().handleEvent({ type: 'figure', png_b64: 'abc123' })
    useOmni
      .getState()
      .handleEvent({ type: 'interpretation', text: 'The mean is elevated. This is notable.' })
    useOmni.getState().handleEvent({ type: 'control_start' })
    useOmni.getState().handleEvent({ type: 'control_result', result: { observed: 1.5 } })
    useOmni.getState().handleEvent({ type: 'control_figure', png_b64: 'def456' })
    useOmni.getState().handleEvent({ type: 'done', attempts: 1 })

    render(<ResultScreen />)

    expect(screen.getByRole('region', { name: 'Computed stats' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: /the mean is elevated/i })).toBeInTheDocument()
    expect(screen.getByRole('region', { name: 'Negative control' })).toBeInTheDocument()
    // Two figures on the page: the main figure and the control's null figure.
    expect(screen.getAllByRole('img')).toHaveLength(2)
  })

  it('the negative-control panel is absent when the run had no control at all', () => {
    useOmni.getState().handleEvent({ type: 'code_done', attempt: 1, code: 'x = 1' })
    useOmni.getState().handleEvent({ type: 'run_start', attempt: 1 })
    useOmni.getState().handleEvent({ type: 'result', result: { mean: 1.5 } })
    useOmni.getState().handleEvent({ type: 'figure', png_b64: 'abc123' })
    useOmni.getState().handleEvent({ type: 'interpretation', text: 'The mean is elevated.' })
    useOmni.getState().handleEvent({ type: 'done', attempts: 1 })

    render(<ResultScreen />)

    expect(screen.queryByRole('region', { name: 'Negative control' })).not.toBeInTheDocument()
  })

  it("shows a re-run control once the run has finished (datasetId/question known)", () => {
    // Setting datasetId/question directly (rather than driving through a
    // mocked run()) since the store<->transport wiring itself is already
    // covered by useOmni.run.test.ts; this test only asserts the UI
    // affordance's visibility rule.
    useOmni.setState({ phase: 'streaming_code', datasetId: 'papalexi', question: 'q' })
    const { rerender } = render(<ResultScreen />)
    expect(screen.queryByRole('button', { name: 're-run' })).not.toBeInTheDocument()

    useOmni.setState({ phase: 'done' })
    rerender(<ResultScreen />)
    expect(screen.getByRole('button', { name: 're-run' })).toBeInTheDocument()
  })
})
