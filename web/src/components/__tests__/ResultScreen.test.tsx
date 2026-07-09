// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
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
  it('renders nothing while phase is idle and no run has ever started (datasetId still null)', () => {
    const { container } = render(<ResultScreen />)
    expect(container).toBeEmptyDOMElement()
  })

  it('shows a calm connecting state (not blank) once datasetId is set but phase is still idle', () => {
    // Mirrors the real post-submit window: run() sets datasetId/question
    // synchronously and resets phase to 'idle' until the first SSE event
    // (see useOmni.ts's run()) -- App.tsx already mounts ResultScreen at
    // that point on `datasetId !== null`, so this must not render blank.
    useOmni.setState({ phase: 'idle', datasetId: 'papalexi', question: 'q' })
    const { container } = render(<ResultScreen />)

    expect(container).not.toBeEmptyDOMElement()
    expect(screen.getByRole('heading')).toHaveTextContent('starting analysis...')
    expect(screen.getByText(/connecting/i)).toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'Generated code' })).not.toBeInTheDocument()
  })

  it('swaps the connecting state for the live code panel once the first code_delta lands', () => {
    useOmni.setState({ phase: 'idle', datasetId: 'papalexi', question: 'q' })
    const { rerender } = render(<ResultScreen />)
    expect(screen.getByRole('region', { name: 'Connecting' })).toBeInTheDocument()

    useOmni.getState().handleEvent({ type: 'code_delta', text: 'import scanpy as sc' })
    rerender(<ResultScreen />)

    expect(screen.queryByRole('region', { name: 'Connecting' })).not.toBeInTheDocument()
    expect(screen.getByRole('region', { name: 'Generated code' })).toBeInTheDocument()
    expect(screen.getByText('scanpy')).toBeInTheDocument()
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

  it('renders the calm honest-failure notice (not StatsReadout) when a done result carries an error/note key -- distinct from both an ordinary success and a real crash', () => {
    useOmni
      .getState()
      .handleEvent({ type: 'code_done', attempt: 1, code: 'plt.text(0.5, 0.5, "no dose metadata")' })
    useOmni.getState().handleEvent({ type: 'run_start', attempt: 1 })
    useOmni.getState().handleEvent({
      type: 'result',
      result: { error: 'no dose metadata', note: 'cannot compute requested score' },
    })
    useOmni.getState().handleEvent({ type: 'figure', png_b64: 'fallback123' })
    useOmni.getState().handleEvent({
      type: 'interpretation',
      text: 'This dataset lacks dose/timepoint metadata, so the requested comparison cannot be computed.',
    })
    useOmni.getState().handleEvent({ type: 'done', attempts: 1 })

    render(<ResultScreen />)

    // Headline distinguishes honest failure from both a normal success
    // ("answered") and a real crash ("could not finish"). Level 1 since
    // HonestFailureNotice and Interpretation each add their own h2 below.
    const headline = screen.getByRole('heading', { level: 1 })
    expect(headline).toHaveTextContent('could not answer that')
    expect(headline).not.toHaveTextContent('could not finish')

    // The calm notice is present; the generic stats table is NOT used for
    // an honest-failure result.
    expect(screen.getByRole('region', { name: 'Could not compute' })).toBeInTheDocument()
    expect(screen.getByText('cannot compute requested score')).toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'Computed stats' })).not.toBeInTheDocument()

    // The labeled fallback figure and the code that ran are STILL shown --
    // this is a done run, never a crash and never a fabricated result.
    expect(screen.getByRole('img')).toBeInTheDocument()
    expect(screen.getByRole('region', { name: 'Generated code' })).toBeInTheDocument()
    expect(screen.queryByText(/^failed:/)).not.toBeInTheDocument()
  })

  it('a real execution failure (phase failed) still reads "could not finish", never the honest-failure copy', () => {
    useOmni.getState().handleEvent({ type: 'code_delta', text: 'x' })
    useOmni.getState().handleEvent({ type: 'failed', reason: 'dataset not found' })
    render(<ResultScreen />)
    expect(screen.getByRole('heading')).toHaveTextContent('could not finish')
    expect(screen.queryByRole('region', { name: 'Could not compute' })).not.toBeInTheDocument()
  })

  it('does not misfire the honest-failure UI for an ordinary result that merely has a "note" field (not an error)', () => {
    useOmni.getState().handleEvent({ type: 'code_done', attempt: 1, code: 'x = 1' })
    useOmni.getState().handleEvent({ type: 'run_start', attempt: 1 })
    useOmni
      .getState()
      .handleEvent({ type: 'result', result: { note: 'clustered', n_clusters: 5 } })
    useOmni.getState().handleEvent({ type: 'figure', png_b64: 'abc' })
    useOmni.getState().handleEvent({ type: 'done', attempts: 1 })

    render(<ResultScreen />)

    expect(screen.getByRole('heading')).toHaveTextContent('answered')
    expect(screen.getByRole('region', { name: 'Computed stats' })).toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'Could not compute' })).not.toBeInTheDocument()
  })

  it('renders StatsReadout, not HonestFailureNotice, for a legitimate result whose "note" merely contains caveat wording like "cannot"', () => {
    // result fields are LLM-authored free text; a successful result can
    // legitimately hedge in prose ("cannot fully rule out...") without that
    // being an honest-failure signal (docs: only a dedicated `error`
    // field/flag counts, never note prose).
    useOmni.getState().handleEvent({ type: 'code_done', attempt: 1, code: 'x = 1' })
    useOmni.getState().handleEvent({ type: 'run_start', attempt: 1 })
    useOmni.getState().handleEvent({
      type: 'result',
      result: { score: 0.42, note: 'cannot rule out a batch effect in this subset' },
    })
    useOmni.getState().handleEvent({ type: 'done', attempts: 1 })

    render(<ResultScreen />)

    expect(screen.getByRole('heading')).toHaveTextContent('answered')
    expect(screen.getByRole('region', { name: 'Computed stats' })).toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'Could not compute' })).not.toBeInTheDocument()
  })

  it('renders HonestFailureNotice, not StatsReadout, for a result carrying a dedicated "error" field', () => {
    useOmni.getState().handleEvent({ type: 'code_done', attempt: 1, code: 'x = 1' })
    useOmni.getState().handleEvent({ type: 'run_start', attempt: 1 })
    useOmni.getState().handleEvent({ type: 'result', result: { error: 'no dose metadata' } })
    useOmni.getState().handleEvent({ type: 'done', attempts: 1 })

    render(<ResultScreen />)

    // Level 1: HonestFailureNotice renders its own h2 below the page h1.
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('could not answer that')
    expect(screen.getByRole('region', { name: 'Could not compute' })).toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'Computed stats' })).not.toBeInTheDocument()
  })

  it('always shows a "new question" control once a run has started, which resets the store back to idle', () => {
    useOmni.getState().handleEvent({ type: 'code_delta', text: 'x' })
    render(<ResultScreen />)

    const button = screen.getByRole('button', { name: 'new question' })
    fireEvent.click(button)

    expect(useOmni.getState().phase).toBe('idle')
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
