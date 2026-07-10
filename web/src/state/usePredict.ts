/**
 * Separate zustand store for the Predict flow (Task C4). Deliberately NOT
 * merged into useOmni.ts -- Predict is additive/independent (see the C4
 * brief's constraints), one POST/response round trip rather than an SSE
 * stream, so it does not share useOmni's phase machine.
 *
 * The in-flight abort handle lives at module scope, same pattern useOmni's
 * `activeHandle` uses: it is plumbing, not UI state, so `predict()`/
 * `reset()` can cancel a previous request without it living in the store.
 */

import { create } from 'zustand'
import { postPredict, PredictHttpError, type Prediction } from '../lib/predict'

export type PredictStatus = 'idle' | 'loading' | 'done' | 'error'

export interface PredictState {
  status: PredictStatus
  query: string | null
  prediction: Prediction | null
  error: string | null
  predict: (query: string) => void
  reset: () => void
}

function initialData() {
  return {
    status: 'idle' as PredictStatus,
    query: null as string | null,
    prediction: null as Prediction | null,
    error: null as string | null,
  }
}

// Honest message for the 503 "no API key configured" case (server/predict.py)
// so this reads distinctly from a generic network/HTTP failure.
const NO_API_KEY_MESSAGE = 'The backend has no API key configured, so it could not predict this.'

let activeController: AbortController | null = null

export const usePredict = create<PredictState>((set) => ({
  ...initialData(),

  predict: (query) => {
    activeController?.abort()
    const controller = new AbortController()
    activeController = controller

    set({ ...initialData(), status: 'loading', query })

    postPredict(query, controller.signal)
      .then((prediction) => {
        if (controller.signal.aborted) return
        set({ status: 'done', prediction, error: null })
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return
        const message =
          err instanceof PredictHttpError && err.status === 503
            ? NO_API_KEY_MESSAGE
            : err instanceof Error
              ? err.message
              : String(err)
        set({ status: 'error', error: message })
      })
  },

  reset: () => {
    activeController?.abort()
    activeController = null
    set({ ...initialData() })
  },
}))
