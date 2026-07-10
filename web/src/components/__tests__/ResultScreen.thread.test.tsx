// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import '@testing-library/jest-dom/vitest'
import ResultScreen from '../ResultScreen'
import { useOmni } from '../../state/useOmni'
import type { AnalyzeHandle, AnalyzeHandlers } from '../../lib/sse'

type HistoryArg = Array<{ question: string; code: string; result: Record<string, unknown> }>

const abortMock = vi.fn()
const analyzeMock = vi.fn(
  (
    _datasetId: string,
    _question: string,
    _handlers: AnalyzeHandlers,
    _history?: HistoryArg,
  ): AnalyzeHandle => ({ abort: abortMock }),
)

// Task F3 thread test: the SSE transport is mocked exactly like
// useOmni.run.test.ts (key-free, no real fetch/backend) so this exercises
// only the thread UI wired on top of the real store -- PriorTurnStrip's
// view/hide toggle, the active turn's body, and RefineInput's gating.
vi.mock('../../lib/sse', () => ({
  analyze: (...args: [string, string, AnalyzeHandlers, HistoryArg?]) => analyzeMock(...args),
}))

function driveFirstTurnToDone() {
  useOmni.getState().run('papalexi', 'which knockout most reduces ISG?')
  const handlers = analyzeMock.mock.calls[analyzeMock.mock.calls.length - 1][2]
  handlers.onEvent?.({ type: 'code_delta', text: 'import scanpy as sc' })
  handlers.onEvent?.({ type: 'code_done', attempt: 1, code: 'import scanpy as sc' })
  handlers.onEvent?.({ type: 'run_start', attempt: 1 })
  handlers.onEvent?.({ type: 'result', result: { mean: 1.5 } })
  handlers.onEvent?.({ type: 'figure', png_b64: 'abc123' })
  handlers.onEvent?.({ type: 'interpretation', text: 'STAT2 knockout reduces ISG the most. It drops score by half.' })
  handlers.onEvent?.({ type: 'done', attempts: 1 })
}

beforeEach(() => {
  window.matchMedia = vi.fn().mockImplementation((query: string) => ({
    matches: false,
    media: query,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  })) as unknown as typeof window.matchMedia
  analyzeMock.mockClear()
  abortMock.mockClear()
  useOmni.getState().reset()
})

afterEach(() => {
  cleanup()
})

describe('ResultScreen thread (Task F3)', () => {
  it('a first turn then a refine renders one prior-turn strip with a working view/hide toggle, plus the active turn body for the 2nd instruction', () => {
    driveFirstTurnToDone()

    const { rerender } = render(<ResultScreen />)
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('answered')

    // Submitting the refine input calls store.refine(), which snapshots
    // turn 1 into `turns` and opens a fresh analyze() call for turn 2.
    fireEvent.change(screen.getByPlaceholderText(/refine this analysis/i), {
      target: { value: 'redo on log dose' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Submit refinement' }))
    rerender(<ResultScreen />)

    expect(analyzeMock).toHaveBeenCalledTimes(2)
    expect(analyzeMock.mock.calls[1][1]).toBe('redo on log dose')

    // Exactly one prior-turn strip, showing Q1's question, collapsed by
    // default (its expanded snapshot is not yet in the document).
    const strip = screen.getByRole('button', { name: /which knockout most reduces ISG\?/i })
    expect(strip).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByText('STAT2 knockout reduces ISG the most.')).not.toBeInTheDocument()

    fireEvent.click(strip)
    expect(strip).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByText('STAT2 knockout reduces ISG the most.')).toBeInTheDocument()

    fireEvent.click(strip)
    expect(strip).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByText('STAT2 knockout reduces ISG the most.')).not.toBeInTheDocument()

    // The active turn's own header headline reflects the fresh 2nd turn,
    // not the finished first one -- refine() resets phase to 'idle' just
    // like run() (the Task 14 "blank-screen flash" fix) until the first
    // code_delta of turn 2 lands, so this reads "starting analysis..."
    // rather than "answered" from the turn that was just filed away.
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('starting analysis...')

    const secondHandlers = analyzeMock.mock.calls[1][2]
    secondHandlers.onEvent?.({ type: 'code_delta', text: 'x' })
    rerender(<ResultScreen />)
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('working on it')
  })

  it('the refine input is disabled while the active turn is running and enabled once it settles', () => {
    driveFirstTurnToDone()
    const { rerender } = render(<ResultScreen />)

    const input = screen.getByPlaceholderText(/refine this analysis/i)
    expect(input).not.toBeDisabled()

    fireEvent.change(input, { target: { value: 'redo on log dose' } })
    fireEvent.click(screen.getByRole('button', { name: 'Submit refinement' }))
    rerender(<ResultScreen />)

    // A fresh turn is now streaming -- the field itself is disabled, not
    // just the submit button, and clears back to empty on submit.
    const runningInput = screen.getByPlaceholderText(/analysis running/i)
    expect(runningInput).toBeDisabled()
    expect(runningInput).toHaveValue('')

    const secondHandlers = analyzeMock.mock.calls[1][2]
    secondHandlers.onEvent?.({ type: 'code_done', attempt: 1, code: 'x = 1' })
    secondHandlers.onEvent?.({ type: 'run_start', attempt: 1 })
    secondHandlers.onEvent?.({ type: 'result', result: { mean: 0.9 } })
    secondHandlers.onEvent?.({ type: 'done', attempts: 1 })
    rerender(<ResultScreen />)

    expect(screen.getByPlaceholderText(/refine this analysis/i)).not.toBeDisabled()
  })

  it('does not submit a whitespace-only refine instruction', () => {
    driveFirstTurnToDone()
    render(<ResultScreen />)

    fireEvent.change(screen.getByPlaceholderText(/refine this analysis/i), {
      target: { value: '   ' },
    })
    expect(screen.getByRole('button', { name: 'Submit refinement' })).toBeDisabled()
    expect(analyzeMock).toHaveBeenCalledTimes(1)
  })

  it('"new question" clears the whole thread back to the Ask screen (idle, no datasetId, no turns)', () => {
    driveFirstTurnToDone()
    const { rerender } = render(<ResultScreen />)

    fireEvent.change(screen.getByPlaceholderText(/refine this analysis/i), {
      target: { value: 'redo on log dose' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Submit refinement' }))
    rerender(<ResultScreen />)
    expect(useOmni.getState().turns.length).toBe(1)

    fireEvent.click(screen.getByRole('button', { name: 'new question' }))
    expect(abortMock).toHaveBeenCalled()
    expect(useOmni.getState().phase).toBe('idle')
    expect(useOmni.getState().datasetId).toBeNull()
    expect(useOmni.getState().turns).toEqual([])

    const { container } = render(<ResultScreen />)
    expect(container).toBeEmptyDOMElement()
  })

  it('hides "re-run" once a thread exists (turns.length > 0), unlike the single-run case', () => {
    driveFirstTurnToDone()
    const { rerender } = render(<ResultScreen />)
    expect(screen.getByRole('button', { name: 're-run' })).toBeInTheDocument()

    fireEvent.change(screen.getByPlaceholderText(/refine this analysis/i), {
      target: { value: 'redo on log dose' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Submit refinement' }))

    const secondHandlers = analyzeMock.mock.calls[1][2]
    secondHandlers.onEvent?.({ type: 'code_done', attempt: 1, code: 'x = 1' })
    secondHandlers.onEvent?.({ type: 'run_start', attempt: 1 })
    secondHandlers.onEvent?.({ type: 'result', result: { mean: 0.9 } })
    secondHandlers.onEvent?.({ type: 'done', attempts: 1 })
    rerender(<ResultScreen />)

    expect(screen.queryByRole('button', { name: 're-run' })).not.toBeInTheDocument()
  })

  it("an expanded prior turn's snapshot is independent of another prior turn's expand state", () => {
    driveFirstTurnToDone()
    const { rerender } = render(<ResultScreen />)

    // Refine into turn 2, finish it, then refine again into turn 3 so two
    // prior strips exist.
    fireEvent.change(screen.getByPlaceholderText(/refine this analysis/i), {
      target: { value: 'redo on log dose' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Submit refinement' }))
    const secondHandlers = analyzeMock.mock.calls[1][2]
    secondHandlers.onEvent?.({ type: 'code_done', attempt: 1, code: 'x = 2' })
    secondHandlers.onEvent?.({ type: 'run_start', attempt: 1 })
    secondHandlers.onEvent?.({ type: 'result', result: { mean: 0.9 } })
    secondHandlers.onEvent?.({
      type: 'interpretation',
      text: 'On log dose the effect is smaller. Still significant though.',
    })
    secondHandlers.onEvent?.({ type: 'done', attempts: 1 })
    rerender(<ResultScreen />)

    fireEvent.change(screen.getByPlaceholderText(/refine this analysis/i), {
      target: { value: 'only the top 20 genes' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Submit refinement' }))
    rerender(<ResultScreen />)

    const strips = screen.getAllByRole('button', { name: /^Q\d /i })
    expect(strips).toHaveLength(2)

    fireEvent.click(strips[1])
    expect(within(strips[1].parentElement!).getByText('On log dose the effect is smaller.')).toBeInTheDocument()
    expect(strips[0]).toHaveAttribute('aria-expanded', 'false')
  })
})
