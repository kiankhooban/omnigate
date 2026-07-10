/**
 * SSE client for POST /api/analyze.
 *
 * The backend streams events over a POST response body (see
 * server/app.py's `event_stream()`), so the browser's native EventSource
 * (GET-only) cannot be used. This opens the stream with `fetch`, reads the
 * body as a ReadableStream, buffers raw text across chunk boundaries,
 * splits on the SSE frame delimiter ("\n\n"), and JSON-parses each frame's
 * `data:` line into one typed event from the engine.analyze() contract
 * (server/engine.py, `analyze()` docstring):
 *
 *   code_delta, code_done, run_start, run_error, run_retry, result,
 *   figure, interpretation, control_start, control_result, control_figure,
 *   control_failed, done, failed.
 */

import { API_BASE } from './api'

export interface CodeDeltaEvent {
  type: 'code_delta'
  text: string
}
export interface CodeDoneEvent {
  type: 'code_done'
  attempt: number
  code: string
}
export interface RunStartEvent {
  type: 'run_start'
  attempt: number
}
export interface RunErrorEvent {
  type: 'run_error'
  attempt: number
  traceback: string
}
export interface RunRetryEvent {
  type: 'run_retry'
  attempt: number
}
export interface ResultEvent {
  type: 'result'
  result: Record<string, unknown>
}
export interface FigureEvent {
  type: 'figure'
  png_b64: string
}
export interface InterpretationEvent {
  type: 'interpretation'
  text: string
}
export interface ControlStartEvent {
  type: 'control_start'
}
export interface ControlResultEvent {
  type: 'control_result'
  // Do not assume exact keys here (observed/null_mean/null_sd/empirical_p/
  // n_perm per the Task 7 handover) -- the store keeps the whole dict.
  result: Record<string, unknown>
}
export interface ControlFigureEvent {
  type: 'control_figure'
  png_b64: string
}
export interface ControlFailedEvent {
  type: 'control_failed'
  reason: string
}
export interface DoneEvent {
  type: 'done'
  attempts: number
}
export interface FailedEvent {
  type: 'failed'
  reason: string
}

export type AnalyzeEvent =
  | CodeDeltaEvent
  | CodeDoneEvent
  | RunStartEvent
  | RunErrorEvent
  | RunRetryEvent
  | ResultEvent
  | FigureEvent
  | InterpretationEvent
  | ControlStartEvent
  | ControlResultEvent
  | ControlFigureEvent
  | ControlFailedEvent
  | DoneEvent
  | FailedEvent

export interface AnalyzeHandlers {
  onEvent?: (event: AnalyzeEvent) => void
  onError?: (error: Error) => void
  onClose?: () => void
}

export interface AnalyzeHandle {
  abort: () => void
}

/**
 * Opens the POST SSE stream to /api/analyze and dispatches each parsed
 * event to `handlers.onEvent` as it arrives. Returns a handle whose
 * `abort()` cancels the in-flight fetch/stream -- used so a re-run can
 * cancel a previous analysis before starting a new one.
 */
export function analyze(
  datasetId: string,
  question: string,
  handlers: AnalyzeHandlers,
  history?: Array<{ question: string; code: string; result: Record<string, unknown> }>,
): AnalyzeHandle {
  const controller = new AbortController()
  // Aborting the fetch's AbortSignal alone does not interrupt a `read()`
  // already pending on an open body stream; the reader itself must be
  // canceled too, so `abort()` below reaches into this once it exists.
  let reader: ReadableStreamDefaultReader<Uint8Array> | null = null

  void (async () => {
    try {
      const res = await fetch(`${API_BASE}/api/analyze`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        // Only include `history` when non-empty so the first-turn request
        // body stays byte-identical to before this field existed.
        body: JSON.stringify({
          dataset_id: datasetId,
          question,
          ...(history && history.length ? { history } : {}),
        }),
        signal: controller.signal,
      })
      if (!res.ok || !res.body) {
        throw new Error(`POST /api/analyze failed: ${res.status} ${res.statusText}`)
      }

      reader = res.body.getReader()
      const decoder = new TextDecoder()
      let buffer = ''

      for (;;) {
        const { done, value } = await reader.read()
        if (done) break
        buffer += decoder.decode(value, { stream: true })

        let sepIndex = buffer.indexOf('\n\n')
        while (sepIndex !== -1) {
          const frame = buffer.slice(0, sepIndex)
          buffer = buffer.slice(sepIndex + 2)
          dispatchFrame(frame, handlers)
          sepIndex = buffer.indexOf('\n\n')
        }
      }

      // Flush a trailing frame that arrived without a final delimiter.
      // Guarded on !aborted like onClose below: a caller-initiated abort
      // can break the read loop while a `data:` frame is still incomplete
      // in the buffer (no trailing \n\n yet), and dispatching that truncated
      // fragment would JSON.parse-fail and fire onError, turning a clean
      // silent abort into a spurious 'failed' phase.
      if (buffer.trim().length > 0 && !controller.signal.aborted) {
        dispatchFrame(buffer, handlers)
      }

      if (!controller.signal.aborted) {
        handlers.onClose?.()
      }
    } catch (err) {
      // A caller-initiated abort must never surface as onError. Swallow both
      // the aborted-signal case and a raw AbortError (some environments
      // reject the pending read()/fetch with AbortError rather than leaving
      // signal.aborted observable here).
      if (controller.signal.aborted) return
      if (err instanceof DOMException && err.name === 'AbortError') return
      handlers.onError?.(err instanceof Error ? err : new Error(String(err)))
    }
  })()

  return {
    abort: () => {
      controller.abort()
      void reader?.cancel().catch(() => {})
    },
  }
}

function dispatchFrame(frame: string, handlers: AnalyzeHandlers): void {
  for (const line of frame.split('\n')) {
    if (!line.startsWith('data:')) continue
    const jsonText = line.slice('data:'.length).trim()
    if (!jsonText) continue
    try {
      const event = JSON.parse(jsonText) as AnalyzeEvent
      handlers.onEvent?.(event)
    } catch {
      handlers.onError?.(new Error(`Failed to parse SSE frame: ${jsonText}`))
    }
  }
}
