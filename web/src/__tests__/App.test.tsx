// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import '@testing-library/jest-dom/vitest'
import App from '../App'
import { useOmni } from '../state/useOmni'
import type { AnalyzeEvent, AnalyzeHandle, AnalyzeHandlers } from '../lib/sse'

/**
 * Task 14: the Ask -> Result wiring test. Exercises App.tsx end to end
 * (through real component rendering, a mocked dataset fetch, and a mocked
 * SSE transport) rather than driving useOmni.handleEvent() directly the way
 * ResultScreen.test.tsx does -- this is the one place that actually proves
 * submitting the Ask screen reaches the store's run() and that App switches
 * screens, since no other test exercises App.tsx at all.
 *
 * App.tsx routes on `store.datasetId` (set synchronously by `run()`), not
 * `store.phase` (which `run()` itself resets to 'idle' and only the first
 * SSE event flips again -- see App.tsx's comment). So right after
 * submitting, the Ask screen is already gone, but ResultScreen's own body
 * (Task 12/13, unchanged here) still gates on `phase === 'idle'` and stays
 * empty until at least one event has arrived -- these tests fire a
 * `code_delta` event where that distinction matters, mirroring what the
 * real backend does the instant it starts streaming.
 */

const abortMock = vi.fn()
let lastHandlers: AnalyzeHandlers | null = null
const analyzeMock = vi.fn(
  (_datasetId: string, _question: string, handlers: AnalyzeHandlers): AnalyzeHandle => {
    lastHandlers = handlers
    return { abort: abortMock }
  },
)

vi.mock('../lib/sse', () => ({
  analyze: (...args: [string, string, AnalyzeHandlers]) => analyzeMock(...args),
}))

vi.mock('../lib/api', () => ({
  API_BASE: 'http://localhost:8000',
  fetchDatasets: vi.fn().mockResolvedValue([
    {
      id: 'papalexi',
      label: 'Papalexi',
      cell_type: 'THP-1 monocytes',
      n_cells: 100,
      n_genes: 200,
      description: 'CRISPR KO screen',
    },
    {
      id: 'sciplex2',
      label: 'Sciplex2',
      cell_type: 'A549',
      n_cells: 50,
      n_genes: 100,
      description: 'drug screen',
    },
  ]),
}))

function stubMatchMedia(reduced = false) {
  window.matchMedia = vi.fn().mockImplementation((query: string) => ({
    matches: query.includes('reduce') && reduced,
    media: query,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  })) as unknown as typeof window.matchMedia
}

async function submitAQuestion(question = 'which knockout reduces the interferon response?') {
  render(<App />)
  await screen.findByRole('radiogroup', { name: 'Dataset' })
  fireEvent.change(screen.getByPlaceholderText(/which knockout kills/i), {
    target: { value: question },
  })
  fireEvent.click(screen.getByRole('button', { name: /run analysis/i }))
}

/**
 * Dispatches a canned SSE event through the mocked transport's `onEvent`
 * handler, wrapped in `act()`: unlike `fireEvent` (which wraps DOM events in
 * `act` for us), calling `lastHandlers.onEvent` directly is a plain JS call
 * outside any React event handler, so without this wrapper the resulting
 * `useOmni` state update can commit after the test's next `screen` query
 * already ran, reading stale DOM.
 */
function fireOnEvent(event: AnalyzeEvent) {
  act(() => {
    lastHandlers?.onEvent?.(event)
  })
}

beforeEach(() => {
  stubMatchMedia(false)
  analyzeMock.mockClear()
  abortMock.mockClear()
  lastHandlers = null
  useOmni.getState().reset()
  abortMock.mockClear() // clear the abort() reset() above may itself trigger
})

afterEach(() => {
  cleanup()
})

describe('App: Ask -> analyze -> Result wiring', () => {
  it('shows the Ask screen first, with no result content mounted', () => {
    render(<App />)
    expect(screen.getByText('what do you want to know?')).toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'Generated code' })).not.toBeInTheDocument()
  })

  it('submitting the Ask screen calls store.run(datasetId, question) and takes the Ask screen off screen immediately', async () => {
    await submitAQuestion('which knockout reduces the interferon response?')

    expect(analyzeMock).toHaveBeenCalledTimes(1)
    const [datasetId, question] = analyzeMock.mock.calls[0]
    expect(datasetId).toBe('papalexi')
    expect(question).toBe('which knockout reduces the interferon response?')

    // The Ask screen is gone the instant run() is called (App routes on
    // `datasetId`, set synchronously by run() -- see App.tsx), even before
    // any SSE event has arrived, so the form cannot be resubmitted
    // mid-flight.
    expect(screen.queryByText('what do you want to know?')).not.toBeInTheDocument()

    // The first SSE event is what makes the Result screen's own body
    // render (it still gates on phase, unchanged from Task 12/13).
    fireOnEvent({ type: 'code_delta', text: 'x' })
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('working on it')
  })

  it('a full canned SSE event sequence renders the code, figure, stats, and interpretation on the Result screen', async () => {
    await submitAQuestion()

    fireOnEvent({ type: 'code_delta', text: 'import scanpy as sc' })
    fireOnEvent({ type: 'code_done', attempt: 1, code: 'import scanpy as sc' })
    fireOnEvent({ type: 'run_start', attempt: 1 })
    fireOnEvent({ type: 'result', result: { mean_expression: 1.5 } })
    fireOnEvent({ type: 'figure', png_b64: 'abc123' })
    fireOnEvent({ type: 'interpretation', text: 'The mean is elevated. It is notable.' })
    fireOnEvent({ type: 'done', attempts: 1 })

    // Level 1: the Interpretation card below also renders its own h2.
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('answered')
    expect(screen.getByRole('region', { name: 'Generated code' })).toBeInTheDocument()
    expect(screen.getByRole('region', { name: 'Computed stats' })).toBeInTheDocument()
    expect(screen.getByRole('img')).toBeInTheDocument()
    expect(
      screen.getByRole('heading', { name: /the mean is elevated/i }),
    ).toBeInTheDocument()
  })

  it('"new question" resets the store, aborts the in-flight stream, and returns to the Ask screen', async () => {
    await submitAQuestion()
    fireOnEvent({ type: 'code_delta', text: 'x' })

    fireEvent.click(screen.getByRole('button', { name: 'new question' }))

    expect(abortMock).toHaveBeenCalledTimes(1)
    expect(useOmni.getState().phase).toBe('idle')
    expect(useOmni.getState().datasetId).toBeNull()
    expect(screen.getByText('what do you want to know?')).toBeInTheDocument()
  })
})
