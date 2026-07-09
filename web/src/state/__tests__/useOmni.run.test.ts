import { beforeEach, describe, expect, it, vi } from 'vitest'
import { useOmni } from '../useOmni'
import type { AnalyzeHandle, AnalyzeHandlers } from '../../lib/sse'

const abortMock1 = vi.fn()
const abortMock2 = vi.fn()
let handlesReturned = 0
const analyzeMock = vi.fn(
  (_datasetId: string, _question: string, _handlers: AnalyzeHandlers): AnalyzeHandle => {
    handlesReturned += 1
    return { abort: handlesReturned === 1 ? abortMock1 : abortMock2 }
  },
)

// Mocks the SSE transport so these tests exercise only the store's run()/
// reset() wiring: no real fetch, no backend, no key. vi.mock calls are
// hoisted above the imports above by vitest's transform.
vi.mock('../../lib/sse', () => ({
  analyze: (...args: [string, string, AnalyzeHandlers]) => analyzeMock(...args),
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
})
