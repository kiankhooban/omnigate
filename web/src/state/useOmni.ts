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

  run: (datasetId: string, question: string) => void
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
    set({ ...initialData(), datasetId, question })
    activeHandle = analyze(datasetId, question, {
      onEvent: (event) => get().handleEvent(event),
      onError: (err) => set({ phase: 'failed', error: err.message }),
    })
  },

  reset: () => {
    activeHandle?.abort()
    activeHandle = null
    set({ ...initialData() })
  },
}))
