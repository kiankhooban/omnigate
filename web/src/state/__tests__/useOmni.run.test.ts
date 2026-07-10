import { beforeEach, describe, expect, it, vi } from 'vitest'
import { useOmni } from '../useOmni'
import type { AnalyzeHandle, AnalyzeHandlers } from '../../lib/sse'

type HistoryArg = Array<{ question: string; code: string; result: Record<string, unknown> }>

const abortMock1 = vi.fn()
const abortMock2 = vi.fn()
let handlesReturned = 0
const analyzeMock = vi.fn(
  (
    _datasetId: string,
    _question: string,
    _handlers: AnalyzeHandlers,
    _history?: HistoryArg,
  ): AnalyzeHandle => {
    handlesReturned += 1
    return { abort: handlesReturned === 1 ? abortMock1 : abortMock2 }
  },
)

// Mocks the SSE transport so these tests exercise only the store's run()/
// reset()/refine() wiring: no real fetch, no backend, no key. vi.mock calls
// are hoisted above the imports above by vitest's transform.
vi.mock('../../lib/sse', () => ({
  analyze: (...args: [string, string, AnalyzeHandlers, HistoryArg?]) => analyzeMock(...args),
}))

beforeEach(() => {
  analyzeMock.mockClear()
  abortMock1.mockClear()
  abortMock2.mockClear()
  handlesReturned = 0
  useOmni.getState().reset()
  abortMock1.mockClear() // clear the abort() the reset() above may have triggered
})

describe('useOmni.run/reset wiring (sse.ts mocked)', () => {
  it('run() calls analyze with datasetId/question and wires onEvent into handleEvent', () => {
    useOmni.getState().run('papalexi', 'what is the mean?')

    expect(analyzeMock).toHaveBeenCalledTimes(1)
    const [datasetId, question, handlers] = analyzeMock.mock.calls[0]
    expect(datasetId).toBe('papalexi')
    expect(question).toBe('what is the mean?')

    handlers.onEvent?.({ type: 'code_delta', text: 'x' })
    expect(useOmni.getState().code).toBe('x')
    expect(useOmni.getState().phase).toBe('streaming_code')
  })

  it('run() aborts a previous in-flight stream before starting a new one', () => {
    useOmni.getState().run('papalexi', 'q1')
    useOmni.getState().run('papalexi', 'q2')

    expect(abortMock1).toHaveBeenCalledTimes(1)
    expect(analyzeMock).toHaveBeenCalledTimes(2)
  })

  it('reset() aborts the in-flight stream and returns to idle', () => {
    useOmni.getState().run('papalexi', 'q1')
    useOmni.getState().reset()

    expect(abortMock1).toHaveBeenCalledTimes(1)
    expect(useOmni.getState().phase).toBe('idle')
  })

  it('onError from the SSE client sets phase failed and stores the message', () => {
    useOmni.getState().run('papalexi', 'q1')
    const handlers = analyzeMock.mock.calls[0][2]
    handlers.onError?.(new Error('network down'))

    expect(useOmni.getState().phase).toBe('failed')
    expect(useOmni.getState().error).toBe('network down')
  })

  it('refine() snapshots the finished turn into `turns`, starts a fresh active turn, and sends history on the 2nd analyze call', () => {
    useOmni.getState().run('papalexi', 'q1')
    const firstHandlers = analyzeMock.mock.calls[0][2]

    // Drive the first turn fully to done.
    firstHandlers.onEvent?.({ type: 'code_delta', text: 'import pandas' })
    firstHandlers.onEvent?.({ type: 'code_done', attempt: 1, code: 'import pandas' })
    firstHandlers.onEvent?.({ type: 'run_start', attempt: 1 })
    firstHandlers.onEvent?.({ type: 'result', result: { mean: 1.5 } })
    firstHandlers.onEvent?.({ type: 'figure', png_b64: 'abc' })
    firstHandlers.onEvent?.({ type: 'interpretation', text: 'the mean is 1.5' })
    firstHandlers.onEvent?.({ type: 'done', attempts: 1 })

    useOmni.getState().refine('redo on log dose')

    const state = useOmni.getState()

    // The finished turn is snapshotted into `turns` with correct per-turn state.
    expect(state.turns.length).toBe(1)
    expect(state.turns[0]).toEqual({
      question: 'q1',
      code: 'import pandas',
      attempts: 1,
      result: { mean: 1.5 },
      figureB64: 'abc',
      interpretation: 'the mean is 1.5',
      control: {},
      phase: 'done',
      error: null,
    })

    // The flat fields are now the fresh second turn.
    expect(state.phase).toBe('idle')
    expect(state.question).toBe('redo on log dose')
    expect(state.code).toBe('')
    expect(state.result).toBeNull()
    expect(state.datasetId).toBe('papalexi')

    // A second-turn event still streams through the flat fields as before.
    expect(analyzeMock).toHaveBeenCalledTimes(2)
    const secondHandlers = analyzeMock.mock.calls[1][2]
    secondHandlers.onEvent?.({ type: 'code_delta', text: 'y' })
    expect(useOmni.getState().phase).toBe('streaming_code')
    expect(useOmni.getState().code).toBe('y')

    // The 2nd analyze call was passed the accumulated history.
    const [datasetId, question, , history] = analyzeMock.mock.calls[1]
    expect(datasetId).toBe('papalexi')
    expect(question).toBe('redo on log dose')
    expect(history).toEqual([{ question: 'q1', code: 'import pandas', result: { mean: 1.5 } }])
  })

  it('refine() aborts the previous in-flight stream before starting the new one', () => {
    useOmni.getState().run('papalexi', 'q1')
    useOmni.getState().refine('redo on log dose')

    expect(abortMock1).toHaveBeenCalledTimes(1)
  })

  it('refine() is a no-op when there is no active session (datasetId null)', () => {
    useOmni.getState().refine('redo on log dose')

    expect(analyzeMock).not.toHaveBeenCalled()
    expect(useOmni.getState().turns).toEqual([])
  })

  it('reset() clears turns after a run + refine', () => {
    useOmni.getState().run('papalexi', 'q1')
    const handlers = analyzeMock.mock.calls[0][2]
    handlers.onEvent?.({ type: 'done', attempts: 1 })
    useOmni.getState().refine('redo on log dose')

    expect(useOmni.getState().turns.length).toBe(1)

    useOmni.getState().reset()

    expect(useOmni.getState().turns).toEqual([])
  })
})
