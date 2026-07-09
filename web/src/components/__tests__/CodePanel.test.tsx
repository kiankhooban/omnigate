// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import '@testing-library/jest-dom/vitest'
import CodePanel from '../CodePanel'
import { useOmni } from '../../state/useOmni'

/**
 * Installs a fake `window.matchMedia` returning `matches: reduced` for the
 * reduced-motion query. jsdom does not implement matchMedia at all, so
 * every test that touches CodePanel needs at least the "not reduced"
 * default, and the reduced-motion test overrides it to true.
 */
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
  useOmni.getState().reset()
})

afterEach(() => {
  cleanup()
})

describe('CodePanel', () => {
  it('renders nothing while phase is idle', () => {
    const { container } = render(<CodePanel />)
    expect(container).toBeEmptyDOMElement()
  })

  it('renders accumulated code from the store and highlights a keyword', () => {
    useOmni.getState().handleEvent({ type: 'code_delta', text: 'import scanpy as sc' })

    render(<CodePanel />)

    expect(screen.getByText('import')).toHaveClass('text-ink-strong')
    expect(screen.getByText('scanpy')).not.toHaveClass('text-ink-strong')
  })

  it('re-renders as more code_delta text arrives (the typing illusion)', () => {
    useOmni.getState().handleEvent({ type: 'code_delta', text: 'import scanpy' })
    const { rerender } = render(<CodePanel />)
    expect(screen.getByText('import')).toBeInTheDocument()

    useOmni.getState().handleEvent({ type: 'code_delta', text: ' as sc' })
    rerender(<CodePanel />)

    expect(screen.getByText('sc')).toBeInTheDocument()
  })

  it('status line reads "writing code..." while streaming_code', () => {
    useOmni.getState().handleEvent({ type: 'code_delta', text: 'x = 1' })
    render(<CodePanel />)
    expect(screen.getByTestId('run-status')).toHaveTextContent('writing code...')
  })

  it('status line reads "running..." while running', () => {
    useOmni.getState().handleEvent({ type: 'code_done', attempt: 1, code: 'x = 1' })
    useOmni.getState().handleEvent({ type: 'run_start', attempt: 1 })
    render(<CodePanel />)
    expect(screen.getByTestId('run-status')).toHaveTextContent('running...')
  })

  it('on a retry: shows the calm "caught an error, fixing it..." status, the attempt number, and a collapsible traceback', () => {
    useOmni.getState().handleEvent({ type: 'code_delta', text: 'bad code' })
    useOmni.getState().handleEvent({ type: 'code_done', attempt: 1, code: 'bad code' })
    useOmni.getState().handleEvent({ type: 'run_start', attempt: 1 })
    useOmni
      .getState()
      .handleEvent({ type: 'run_error', attempt: 1, traceback: 'NameError: x is not defined' })
    useOmni.getState().handleEvent({ type: 'run_retry', attempt: 2 })

    render(<CodePanel />)

    expect(screen.getByTestId('run-status')).toHaveTextContent('caught an error, fixing it...')
    expect(screen.getByText('attempt 2')).toBeInTheDocument()

    // Traceback is collapsed by default -- not in the document as text yet.
    expect(screen.queryByText('NameError: x is not defined')).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: /show traceback/i }))
    expect(screen.getByText('NameError: x is not defined')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: /hide traceback/i }))
    expect(screen.queryByText('NameError: x is not defined')).not.toBeInTheDocument()
  })

  it('the corrected code types back in after a retry (code resets, then accumulates again)', () => {
    useOmni.getState().handleEvent({ type: 'code_delta', text: 'bad code' })
    useOmni.getState().handleEvent({ type: 'run_error', attempt: 1, traceback: 'boom' })
    useOmni.getState().handleEvent({ type: 'run_retry', attempt: 2 })

    const { rerender } = render(<CodePanel />)
    expect(screen.queryByText('bad')).not.toBeInTheDocument()

    useOmni.getState().handleEvent({ type: 'code_delta', text: 'good = 1' })
    rerender(<CodePanel />)

    expect(screen.getByText('good')).toBeInTheDocument()
    // The retry banner (with the attempt badge) survives into the
    // corrected attempt so the self-correction context stays legible.
    expect(screen.getByText('attempt 2')).toBeInTheDocument()
  })

  it('gates the failure message on phase === "failed", not merely on error being set', () => {
    // run_error alone sets `error` but does not fail the run.
    useOmni.getState().handleEvent({ type: 'code_delta', text: 'x' })
    useOmni.getState().handleEvent({ type: 'run_error', attempt: 1, traceback: 'mid-retry boom' })
    render(<CodePanel />)
    expect(screen.queryByText(/^failed:/)).not.toBeInTheDocument()
  })

  it('shows the failure reason once phase is "failed"', () => {
    useOmni.getState().handleEvent({ type: 'code_delta', text: 'x' })
    useOmni.getState().handleEvent({ type: 'failed', reason: 'dataset not found' })
    render(<CodePanel />)
    expect(screen.getByText('failed: dataset not found')).toBeInTheDocument()
  })

  it('collapse toggle hides and re-shows the code', () => {
    useOmni.getState().handleEvent({ type: 'code_delta', text: 'import scanpy' })
    render(<CodePanel />)

    expect(screen.getByText('scanpy')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: /hide code/i }))
    expect(screen.queryByText('scanpy')).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: /show code/i }))
    expect(screen.getByText('scanpy')).toBeInTheDocument()
  })

  it('renders a blinking cursor while streaming_code, by default (motion allowed)', () => {
    useOmni.getState().handleEvent({ type: 'code_delta', text: 'x = 1' })
    const { container } = render(<CodePanel />)
    expect(container.querySelector('.cursor-blink')).toBeInTheDocument()
  })

  it('disables the blinking cursor under prefers-reduced-motion', () => {
    stubMatchMedia(true)
    useOmni.getState().handleEvent({ type: 'code_delta', text: 'x = 1' })
    const { container } = render(<CodePanel />)
    expect(container.querySelector('.cursor-blink')).not.toBeInTheDocument()
  })

  it('never shows the cursor once running (only while actively streaming_code)', () => {
    useOmni.getState().handleEvent({ type: 'code_done', attempt: 1, code: 'x = 1' })
    useOmni.getState().handleEvent({ type: 'run_start', attempt: 1 })
    const { container } = render(<CodePanel />)
    expect(container.querySelector('.cursor-blink')).not.toBeInTheDocument()
  })

  it('under reduced motion, does not reveal the partial code while streaming_code (shows the placeholder instead)', () => {
    stubMatchMedia(true)
    useOmni.getState().handleEvent({ type: 'code_delta', text: 'import scanpy' })
    render(<CodePanel />)

    expect(screen.queryByText('import')).not.toBeInTheDocument()
    expect(screen.queryByText('scanpy')).not.toBeInTheDocument()
    expect(screen.getByText('waiting for the first token...')).toBeInTheDocument()
  })

  it('under reduced motion, still does not reveal the code as more code_delta text arrives while streaming_code', () => {
    stubMatchMedia(true)
    useOmni.getState().handleEvent({ type: 'code_delta', text: 'import scanpy' })
    const { rerender } = render(<CodePanel />)

    useOmni.getState().handleEvent({ type: 'code_delta', text: ' as sc' })
    rerender(<CodePanel />)

    expect(screen.queryByText('sc')).not.toBeInTheDocument()
    expect(screen.getByText('waiting for the first token...')).toBeInTheDocument()
  })

  it('under reduced motion, shows the full code at once once the phase settles past streaming_code', () => {
    stubMatchMedia(true)
    useOmni.getState().handleEvent({ type: 'code_delta', text: 'import scanpy as sc' })
    useOmni.getState().handleEvent({ type: 'run_start', attempt: 1 })

    render(<CodePanel />)

    expect(screen.getByText('import')).toBeInTheDocument()
    expect(screen.getByText('scanpy')).toBeInTheDocument()
    expect(screen.queryByText('waiting for the first token...')).not.toBeInTheDocument()
  })

  it('motion-tolerant path is unchanged: code still types in live when reducedMotion is false', () => {
    stubMatchMedia(false)
    useOmni.getState().handleEvent({ type: 'code_delta', text: 'import scanpy' })
    const { rerender } = render(<CodePanel />)
    expect(screen.getByText('import')).toBeInTheDocument()

    useOmni.getState().handleEvent({ type: 'code_delta', text: ' as sc' })
    rerender(<CodePanel />)

    expect(screen.getByText('sc')).toBeInTheDocument()
  })

  it('once a retry resolves to done, shows a calm past-tense "recovered after 1 error" note instead of the present-progressive banner', () => {
    useOmni.getState().handleEvent({ type: 'code_delta', text: 'bad code' })
    useOmni.getState().handleEvent({ type: 'code_done', attempt: 1, code: 'bad code' })
    useOmni.getState().handleEvent({ type: 'run_start', attempt: 1 })
    useOmni
      .getState()
      .handleEvent({ type: 'run_error', attempt: 1, traceback: 'NameError: x is not defined' })
    useOmni.getState().handleEvent({ type: 'run_retry', attempt: 2 })
    useOmni.getState().handleEvent({ type: 'code_delta', text: 'good = 1' })
    useOmni.getState().handleEvent({ type: 'code_done', attempt: 2, code: 'good = 1' })
    useOmni.getState().handleEvent({ type: 'run_start', attempt: 2 })
    useOmni.getState().handleEvent({ type: 'done', attempts: 2 })

    render(<CodePanel />)

    expect(screen.getByTestId('run-status')).toHaveTextContent('done (attempt 2).')
    expect(screen.queryByText(/caught an error, fixing it\.\.\./)).not.toBeInTheDocument()
    expect(screen.getByText('recovered after 1 error.')).toBeInTheDocument()

    // The traceback stays collapsible/available after resolution.
    fireEvent.click(screen.getByRole('button', { name: /show traceback/i }))
    expect(screen.getByText('NameError: x is not defined')).toBeInTheDocument()
  })
})
