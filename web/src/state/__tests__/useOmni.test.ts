import { beforeEach, describe, expect, it } from 'vitest'
import { useOmni } from '../useOmni'

beforeEach(() => {
  useOmni.getState().reset()
})

describe('useOmni store transitions (driven directly via handleEvent, no backend)', () => {
  it('normal run: code_delta*, code_done, run_start, result, figure, interpretation, control_*, done -> phase done with everything populated', () => {
    const { handleEvent } = useOmni.getState()

    handleEvent({ type: 'code_delta', text: 'import pandas' })
    handleEvent({ type: 'code_delta', text: ' as pd' })
    expect(useOmni.getState().phase).toBe('streaming_code')
    expect(useOmni.getState().code).toBe('import pandas as pd')

    handleEvent({ type: 'code_done', attempt: 1, code: 'import pandas as pd' })
    handleEvent({ type: 'run_start', attempt: 1 })
    expect(useOmni.getState().phase).toBe('running')

    handleEvent({ type: 'result', result: { mean: 1.5 } })
    handleEvent({ type: 'figure', png_b64: 'abc123' })
    handleEvent({ type: 'interpretation', text: 'the mean is 1.5' })
    // Store data populates while still running; phase only advances on
    // control_start/done, not merely because result/figure/interpretation
    // arrived.
    expect(useOmni.getState().phase).toBe('running')

    handleEvent({ type: 'control_start' })
    expect(useOmni.getState().phase).toBe('controlling')

    handleEvent({
      type: 'control_result',
      result: { observed: 1.5, null_mean: 0.1, null_sd: 0.2, empirical_p: 0.03, n_perm: 1000 },
    })
    handleEvent({ type: 'control_figure', png_b64: 'def456' })
    handleEvent({ type: 'done', attempts: 1 })

    const state = useOmni.getState()
    expect(state.phase).toBe('done')
    expect(state.code).toBe('import pandas as pd')
    expect(state.attempts).toBe(1)
    expect(state.result).toEqual({ mean: 1.5 })
    expect(state.figureB64).toBe('abc123')
    expect(state.interpretation).toBe('the mean is 1.5')
    expect(state.control.result).toEqual({
      observed: 1.5,
      null_mean: 0.1,
      null_sd: 0.2,
      empirical_p: 0.03,
      n_perm: 1000,
    })
    expect(state.control.figureB64).toBe('def456')
    expect(state.control.failedReason).toBeUndefined()
    expect(state.error).toBeNull()
  })

  it('error + retry: run_error then run_retry resets code and bumps attempts, phase retrying; then a clean second attempt reaches done', () => {
    const { handleEvent } = useOmni.getState()

    handleEvent({ type: 'code_delta', text: 'bad code' })
    handleEvent({ type: 'code_done', attempt: 1, code: 'bad code' })
    handleEvent({ type: 'run_start', attempt: 1 })
    handleEvent({ type: 'run_error', attempt: 1, traceback: 'NameError: x is not defined' })
    handleEvent({ type: 'run_retry', attempt: 2 })

    let state = useOmni.getState()
    expect(state.phase).toBe('retrying')
    expect(state.attempts).toBe(2)
    expect(state.code).toBe('')
    expect(state.error).toBe('NameError: x is not defined')

    handleEvent({ type: 'code_delta', text: 'good code' })
    handleEvent({ type: 'code_done', attempt: 2, code: 'good code' })
    handleEvent({ type: 'run_start', attempt: 2 })
    handleEvent({ type: 'result', result: { mean: 2 } })
    handleEvent({ type: 'figure', png_b64: 'x' })
    handleEvent({ type: 'interpretation', text: 'y' })
    handleEvent({ type: 'done', attempts: 2 })

    state = useOmni.getState()
    expect(state.phase).toBe('done')
    expect(state.attempts).toBe(2)
    expect(state.code).toBe('good code')
  })

  it('control_failed: sets control.failedReason, leaves control.result unset, and the run still resolves to done', () => {
    const { handleEvent } = useOmni.getState()

    handleEvent({ type: 'code_done', attempt: 1, code: 'c' })
    handleEvent({ type: 'run_start', attempt: 1 })
    handleEvent({ type: 'result', result: {} })
    handleEvent({ type: 'figure', png_b64: 'x' })
    handleEvent({ type: 'interpretation', text: 'y' })
    handleEvent({ type: 'control_start' })
    handleEvent({ type: 'control_failed', reason: 'not enough perturbations for a null' })
    handleEvent({ type: 'done', attempts: 1 })

    const state = useOmni.getState()
    expect(state.phase).toBe('done')
    expect(state.control.failedReason).toBe('not enough perturbations for a null')
    expect(state.control.result).toBeUndefined()
    expect(state.control.figureB64).toBeUndefined()
  })

  it('failed terminal: sets phase failed and stores the reason', () => {
    const { handleEvent } = useOmni.getState()

    handleEvent({ type: 'code_delta', text: 'c' })
    handleEvent({ type: 'run_start', attempt: 1 })
    handleEvent({ type: 'failed', reason: 'dataset not found' })

    const state = useOmni.getState()
    expect(state.phase).toBe('failed')
    expect(state.error).toBe('dataset not found')
  })

  it('reset() returns to idle with all fields cleared', () => {
    const { handleEvent, reset } = useOmni.getState()
    handleEvent({ type: 'code_delta', text: 'x' })
    handleEvent({ type: 'done', attempts: 1 })

    reset()

    const state = useOmni.getState()
    expect(state.phase).toBe('idle')
    expect(state.code).toBe('')
    expect(state.attempts).toBe(1)
    expect(state.result).toBeNull()
    expect(state.figureB64).toBeNull()
    expect(state.interpretation).toBeNull()
    expect(state.control).toEqual({})
    expect(state.error).toBeNull()
  })
})
