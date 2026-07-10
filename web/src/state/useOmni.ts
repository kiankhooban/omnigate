/**
 * zustand store driving the app through the analysis phases.
 *
 * `run()` opens the SSE stream via lib/sse.ts's `analyze()` and maps each
 * event from the full contract (code_delta..failed, including the
 * control_* trio) onto a state transition. `handleEvent` is exposed on the
 * store so tests can drive it directly with a canned event sequence,
 * without going through a real fetch/backend.
 */

import { create } from 'zustand'
import { analyze } from '../lib/sse'
import type { AnalyzeEvent, AnalyzeHandle } from '../lib/sse'

export type Phase =
  | 'idle'
  | 'streaming_code'
  | 'running'
  | 'retrying'
  | 'controlling'
  | 'done'
  | 'failed'

export interface ControlState {
  result?: Record<string, unknown>
  figureB64?: string
  failedReason?: string
}

/** A single completed turn in the refine thread: one full analysis (its own
 * code stream, result/figure/interpretation, control, and honest-failure
 * path). See `snapshotActiveTurn` for how the active turn (still living in
 * the flat state fields below) is converted into one of these. */
export interface Turn {
  question: string
  code: string
  attempts: number
  result: Record<string, unknown> | null
  figureB64: string | null
  interpretation: string | null
  control: ControlState
  phase: Phase
  error: string | null
}

export interface OmniState {
  phase: Phase
  code: string
  attempts: number
  result: Record<string, unknown> | null
  figureB64: string | null
  interpretation: string | null
  control: ControlState
  error: string | null
  /** The dataset/question of the current (or most recently finished) run,
   * kept around purely so the Task 13 "re-run" control can call `run()`
   * again with the same arguments without the caller having to remember
   * them separately. Not part of the SSE event contract. */
  datasetId: string | null
  question: string | null
  /** Completed PRIOR turns only -- the active (in-flight or most recently
   * finished) turn lives in the flat fields above, not here. `[]` for a
   * fresh single-run session. The full visible thread is
   * `[...turns, snapshotActiveTurn(state)]`. */
  turns: Turn[]

  run: (datasetId: string, question: string) => void
  refine: (instruction: string) => void
  reset: () => void
  handleEvent: (event: AnalyzeEvent) => void
}

interface DataFields {
  phase: Phase
  code: string
  attempts: number
  result: Record<string, unknown> | null
  figureB64: string | null
  interpretation: string | null
  control: ControlState
  error: string | null
  datasetId: string | null
  question: string | null
  turns: Turn[]
}

function initialData(): DataFields {
  return {
    phase: 'idle',
    code: '',
    attempts: 1,
    result: null,
    figureB64: null,
    interpretation: null,
    control: {},
    error: null,
    datasetId: null,
    question: null,
    turns: [],
  }
}

/** Picks the 9 turn fields off the flat state to snapshot the current
 * active turn as a `Turn`, e.g. when `refine()` files it into `turns` or
 * when a caller (F3's thread UI) wants to render `[...turns, active]`. */
export function snapshotActiveTurn(s: OmniState): Turn {
  return {
    question: s.question ?? '',
    code: s.code,
    attempts: s.attempts,
    result: s.result,
    figureB64: s.figureB64,
    interpretation: s.interpretation,
    control: s.control,
    phase: s.phase,
    error: s.error,
  }
}

// Holds the in-flight stream's abort handle outside the store itself: it is
// not UI state, just plumbing so `run()`/`reset()` can cancel a previous
// stream before starting or clearing a new one.
let activeHandle: AnalyzeHandle | null = null

export const useOmni = create<OmniState>((set, get) => ({
  ...initialData(),

  handleEvent: (event) => {
    switch (event.type) {
      case 'code_delta':
        set((s) => ({ phase: 'streaming_code', code: s.code + event.text }))
        return
      case 'code_done':
        set({ code: event.code })
        return
      case 'run_start':
        set({ phase: 'running' })
        return
      case 'run_error':
        set({ error: event.traceback })
        return
      case 'run_retry':
        set({ phase: 'retrying', code: '', attempts: event.attempt })
        return
      case 'result':
        set({ result: event.result })
        return
      case 'figure':
        set({ figureB64: event.png_b64 })
        return
      case 'interpretation':
        set({ interpretation: event.text })
        return
      case 'control_start':
        set({ phase: 'controlling' })
        return
      case 'control_result':
        set((s) => ({ control: { ...s.control, result: event.result } }))
        return
      case 'control_figure':
        set((s) => ({ control: { ...s.control, figureB64: event.png_b64 } }))
        return
      case 'control_failed':
        set((s) => ({ control: { ...s.control, failedReason: event.reason } }))
        return
      case 'done':
        set({ phase: 'done', attempts: event.attempts })
        return
      case 'failed':
        set({ phase: 'failed', error: event.reason })
        return
      default: {
        // Exhaustiveness check: fails to compile if a contract event is
        // added to AnalyzeEvent without a case here.
        const _exhaustive: never = event
        void _exhaustive
      }
    }
  },

  run: (datasetId, question) => {
    activeHandle?.abort()
    // initialData() includes turns: [], so this also starts a fresh thread.
    set({ ...initialData(), datasetId, question })
    activeHandle = analyze(datasetId, question, {
      onEvent: (event) => get().handleEvent(event),
      onError: (err) => set({ phase: 'failed', error: err.message }),
    })
  },

  refine: (instruction) => {
    const s = get()
    // refine() only continues an existing session; a fresh session has no
    // dataset to refine against yet.
    if (s.datasetId === null) return

    activeHandle?.abort()

    const active = snapshotActiveTurn(s)
    // History sent to the backend: every turn so far (prior + the one just
    // finished) that has a computed result, oldest first. The backend caps
    // this to the last 4 turns -- do not re-cap here.
    const history = [...s.turns, active]
      .filter((t) => t.result !== null)
      .map((t) => ({ question: t.question, code: t.code, result: t.result! }))

    set({ ...initialData(), datasetId: s.datasetId, question: instruction, turns: [...s.turns, active] })
    activeHandle = analyze(
      s.datasetId,
      instruction,
      {
        onEvent: (event) => get().handleEvent(event),
        onError: (err) => set({ phase: 'failed', error: err.message }),
      },
      history,
    )
  },

  reset: () => {
    activeHandle?.abort()
    activeHandle = null
    set({ ...initialData() })
  },
}))
