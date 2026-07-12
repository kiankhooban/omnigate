// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import '@testing-library/jest-dom/vitest'
import App from '../App'
import { useOmni } from '../state/useOmni'
import { usePredict } from '../state/usePredict'
import type { AnalyzeEvent, AnalyzeHandle, AnalyzeHandlers } from '../lib/sse'
import type { Prediction } from '../lib/predict'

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

const postPredictMock = vi.fn()

vi.mock('../lib/predict', async () => {
  const actual = await vi.importActual<typeof import('../lib/predict')>('../lib/predict')
  return {
    ...actual,
    postPredict: (...args: [string, AbortSignal | undefined]) => postPredictMock(...args),
  }
})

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
  fetchAtlas: vi.fn().mockResolvedValue({
    datasets: ['papalexi', 'sciplex2'],
    n: 13,
    domains: [
      { domain: 'interferon', count: 9, labels: [] },
      { domain: 'drug', count: 4, labels: [] },
    ],
  }),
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
  postPredictMock.mockReset()
  lastHandlers = null
  useOmni.getState().reset()
  usePredict.getState().reset()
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

const FAKE_PREDICTION: Prediction = {
  status: 'predicted',
  query: 'knock out JAK1',
  targets: ['JAK1'],
  type: 'gene_ko',
  confidence: { level: 'high', score: 0.8, reason: 'strong analog agreement' },
  de_genes: [{ gene: 'STAT1', direction: 'down', score: 1.2 }],
  analogs: [],
  mechanism: '',
  novelty: '',
  worth_testing: { verdict: '', reason: '' },
  provenance: 'Computed distance-weighted blend of 1 real measured signature.',
  audit: {
    domain: 'interferon',
    n: 1,
    random_neighbors_mean: { jaccard: 0.1, directional: 0.5 },
    cosine_neighbors_mean: { jaccard: 0.3, directional: 0.7 },
    arm_difference_ci: {
      pair: 'cosine_neighbors-random_neighbors',
      directional: { mean_diff: 0.2, ci_low: 0.05, ci_high: 0.35 },
      jaccard: { mean_diff: 0.1, ci_low: 0.02, ci_high: 0.2 },
    },
  },
  analog_similarity: {},
}

/**
 * Task C4: App's three-screen routing. `usePredict().status !== 'idle'`
 * takes priority over `datasetId !== null`, which itself takes priority
 * over the front door -- see App.tsx's routing comment. These tests drive
 * each of the three branches independently, without weakening the Ask ->
 * analyze -> Result tests above.
 */
describe('App: three-screen routing (Analyze / Predict / front door)', () => {
  it('front door (idle + no dataset) shows the mode toggle defaulting to Analyze', () => {
    render(<App />)
    expect(screen.getByRole('radiogroup', { name: 'Mode' })).toBeInTheDocument()
    expect(screen.getByRole('radio', { name: 'Analyze' })).toBeChecked()
    expect(screen.getByText('what do you want to know?')).toBeInTheDocument()
  })

  it('switching the mode toggle to Predict swaps in the Predict front door and submitting calls usePredict().predict', async () => {
    postPredictMock.mockReturnValue(new Promise(() => {})) // never resolves in this test
    render(<App />)

    fireEvent.click(screen.getByRole('radio', { name: 'Predict' }))
    expect(screen.getByText('what if you perturb...?')).toBeInTheDocument()
    expect(screen.queryByText('what do you want to know?')).not.toBeInTheDocument()

    fireEvent.change(screen.getByPlaceholderText(/knock out JAK1/i), {
      target: { value: 'knock out JAK1' },
    })
    fireEvent.click(screen.getByRole('button', { name: /predict effect/i }))

    expect(postPredictMock).toHaveBeenCalledTimes(1)
    expect(postPredictMock.mock.calls[0][0]).toBe('knock out JAK1')
  })

  it('predict status non-idle renders PredictScreen, taking priority even if a dataset is also set', () => {
    postPredictMock.mockReturnValue(new Promise(() => {})) // never resolves in this test
    act(() => {
      usePredict.getState().predict('knock out JAK1')
    })
    render(<App />)

    expect(screen.getByRole('heading', { level: 1, name: 'predicting...' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'new prediction' })).toBeInTheDocument()
    expect(screen.queryByText('what do you want to know?')).not.toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'Generated code' })).not.toBeInTheDocument()
  })

  it('idle predict status + datasetId set renders ResultScreen (Analyze unaffected)', async () => {
    await submitAQuestion()
    fireOnEvent({ type: 'code_delta', text: 'x' })

    expect(usePredict.getState().status).toBe('idle')
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('working on it')
    expect(screen.getByRole('region', { name: 'Generated code' })).toBeInTheDocument()
  })

  it('a resolved prediction renders the PredictionCard on PredictScreen', async () => {
    postPredictMock.mockResolvedValue(FAKE_PREDICTION)
    render(<App />)

    act(() => {
      usePredict.getState().predict('knock out JAK1')
    })

    await screen.findByRole('heading', { level: 1, name: 'predicted' })
    expect(screen.getByRole('heading', { name: 'JAK1' })).toBeInTheDocument()
  })
})
