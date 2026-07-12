import { usePredict, type PredictStatus } from '../state/usePredict'
import AuditPanel from './AuditPanel'
import PredictionCard from './PredictionCard'

function headline(status: PredictStatus): string {
  switch (status) {
    case 'idle':
      return ''
    case 'loading':
      return 'predicting...'
    case 'done':
      return 'predicted'
    case 'error':
      return 'could not predict that'
  }
}

/**
 * The calm pre-result status for the loading state (Task C4), same shell
 * convention as ResultScreen's ConnectingIndicator: a hairline card with a
 * pulsing dot, reduced-motion-safe via index.css's global
 * `prefers-reduced-motion` rule (no separate branch needed here).
 */
function PredictingIndicator() {
  return (
    <section
      aria-label="Predicting"
      className="min-w-0 overflow-hidden panel-inset"
    >
      <header className="flex flex-wrap items-center gap-3 border-b border-hairline bg-surface px-5 py-3">
        <span className="font-sans text-xs uppercase tracking-[0.06em] text-faint">Prediction</span>
        <span aria-live="polite" className="flex items-center gap-2 font-mono text-xs text-muted">
          <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-cool animate-pulse" />
          predicting...
        </span>
      </header>
      <p className="px-5 py-4 font-mono text-[13px] text-faint">
        computing a distance-weighted blend of measured signatures...
      </p>
    </section>
  )
}

/**
 * The honest error state for a failed /api/predict call (Task C4) -- most
 * notably a 503 (backend has no API key configured, see lib/predict.ts's
 * PredictHttpError). A legible panel, never a blank screen, mirroring how
 * HonestFailureNotice reads for the Analyze flow's own honest-failure case.
 */
function PredictErrorPanel({ message }: { message: string }) {
  return (
    <section aria-label="Prediction error" className="panel p-6">
      <p className="font-sans text-xs uppercase tracking-[0.06em] text-faint">Could not predict</p>
      <h2 className="mt-2 text-balance font-display text-2xl leading-snug text-ink-strong sm:text-3xl">
        This prediction could not be computed.
      </h2>
      <p className="mt-3 font-sans text-sm leading-relaxed text-muted">{message}</p>
    </section>
  )
}

/**
 * The Predict results screen (Task C4): left-aligned editorial workspace,
 * same layout convention as ResultScreen (`ResultScreen.tsx`'s header +
 * `max-w-content` workspace branch). Reads entirely off usePredict --
 * useOmni is untouched, per the brief's hard constraint that Predict is
 * additive and independent.
 */
function PredictScreen() {
  const status = usePredict((s) => s.status)
  const query = usePredict((s) => s.query)
  const prediction = usePredict((s) => s.prediction)
  const error = usePredict((s) => s.error)
  const reset = usePredict((s) => s.reset)

  if (status === 'idle') return null

  return (
    <div className="relative mx-auto flex w-full max-w-content flex-col gap-8 px-6 py-16 text-left sm:px-10">
      {/* Top bar + editorial headline: matches the front door and ResultScreen. */}
      <header className="animate-enter flex flex-col gap-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <span className="font-display text-2xl leading-none tracking-[0.02em] text-ink-strong">OmniGate</span>
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={reset}
              className="rounded-full border border-hairline px-4 py-1.5 font-sans text-xs uppercase tracking-[0.06em] text-faint transition-colors duration-150 ease-out hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring active:scale-[0.97]"
            >
              new prediction
            </button>
          </div>
        </div>
        <h1 className="display-caps font-display text-[clamp(2.5rem,5vw,3.75rem)] leading-[0.95] text-ink-strong">
          {headline(status)}
        </h1>
      </header>

      {status === 'loading' && <PredictingIndicator />}

      {status === 'error' && <PredictErrorPanel message={error ?? `Could not predict "${query ?? ''}".`} />}

      {status === 'done' && prediction && <PredictionCard prediction={prediction} />}

      {/* Task C5: the self-audit trust centerpiece, shown once a prediction
          has landed (not during the loading spinner, where it read as if it
          were computing for THIS query). It is a GLOBAL, precomputed
          property of the atlas + method -- the same numbers for every query
          by design -- so it belongs under the finished card as the trust
          frame, not attached to the in-flight prediction. AuditPanel
          triggers its own useAudit().load() on mount; that load is
          idempotent/cached (module-level fetch-once), so it never refetches
          across repeated predictions. */}
      {status === 'done' && <AuditPanel />}
    </div>
  )
}

export default PredictScreen
