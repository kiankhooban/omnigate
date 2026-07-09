import { useState } from 'react'
import { useOmni } from '../state/useOmni'
import type { Phase } from '../state/useOmni'
import { highlightLine, type TokenType } from '../lib/highlightPython'
import { useReducedMotion } from '../lib/useReducedMotion'

const TOKEN_CLASS: Record<TokenType, string> = {
  keyword: 'text-ink-strong font-medium',
  string: 'text-accent-blue',
  comment: 'italic text-faint',
  number: 'text-muted',
  plain: '',
}

/**
 * The run-status line's primary text, keyed by phase. Exact wording for
 * streaming_code/running/retrying is spec'd verbatim in the Task 12 brief
 * ("writing code...", "running...", "caught an error, fixing it..."); the
 * attempt suffix only appears once a retry has actually happened
 * (attempts > 1), so a clean first-try run stays exactly the spec strings.
 */
function statusText(phase: Phase, attempts: number): string {
  switch (phase) {
    case 'idle':
      return ''
    case 'streaming_code':
      return attempts > 1 ? `writing code... (attempt ${attempts})` : 'writing code...'
    case 'running':
      return attempts > 1 ? `running... (attempt ${attempts})` : 'running...'
    case 'retrying':
      return 'caught an error, fixing it...'
    case 'controlling':
      return 'checking against a random baseline...'
    case 'done':
      return attempts > 1 ? `done (attempt ${attempts}).` : 'done.'
    case 'failed':
      return 'failed.'
  }
}

/**
 * Task 12's signature panel: renders `store.code` live in IBM Plex Mono as
 * `code_delta` events accumulate it (see useOmni.ts's handleEvent -- the
 * store does the accumulating, this component just re-renders on every
 * change, which *is* the typing illusion; no extra JS-driven reveal is
 * layered on top). Shown by default, collapsible. A calm run-status line
 * sits in the header; on a retry, a separate banner carries the
 * self-correction beat with a collapsible traceback and the attempt count,
 * switching to a calm past-tense note once the run is done. Gated per the
 * brief: only phase === 'failed' shows a failure reason, even though
 * `error` is also non-null mid-retry.
 *
 * Under prefers-reduced-motion, the code body does not reveal token by
 * token either: while phase === 'streaming_code' the display code is held
 * back (empty/placeholder) and the full code appears at once as soon as
 * the phase moves past streaming (running/retrying/done/failed). The
 * motion-tolerant path is unchanged and still shows `code` live.
 */
function CodePanel() {
  const phase = useOmni((s) => s.phase)
  const code = useOmni((s) => s.code)
  const attempts = useOmni((s) => s.attempts)
  const error = useOmni((s) => s.error)
  const reducedMotion = useReducedMotion()
  const [collapsed, setCollapsed] = useState(false)
  const [tracebackOpen, setTracebackOpen] = useState(false)

  if (phase === 'idle') return null

  const displayCode = reducedMotion && phase === 'streaming_code' ? '' : code
  const lines = displayCode.split('\n')
  const showCursor = phase === 'streaming_code' && !reducedMotion
  // The self-correction beat: a retry has happened (attempts > 1) and the
  // traceback that caused it is still on hand, and we haven't moved past a
  // terminal failure. Persists through the rest of the corrected attempt
  // (not just the instant 'retrying' phase) so the traceback stays
  // reachable while the corrected code types in and runs. Once the run
  // settles at 'done', the copy below switches from present-progressive
  // to past-tense so it does not read as still-in-progress next to "done".
  const showRetryInfo = attempts > 1 && error !== null && phase !== 'failed'
  const retryResolved = phase === 'done'

  return (
    <section
      aria-label="Generated code"
      className="min-w-0 overflow-hidden rounded-2xl border border-hairline bg-surface-2"
    >
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-hairline bg-surface px-5 py-3">
        <div className="flex flex-wrap items-center gap-3">
          <span className="font-sans text-xs uppercase tracking-[0.06em] text-faint">
            Generated code
          </span>
          <span
            data-testid="run-status"
            aria-live="polite"
            className="font-mono text-xs text-muted"
          >
            {statusText(phase, attempts)}
          </span>
        </div>
        <div className="flex items-center gap-3">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-hairline bg-surface-2 px-2.5 py-1 font-sans text-[11px] uppercase tracking-[0.06em] text-faint">
            <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-cool" />
            ran on real data
          </span>
          <button
            type="button"
            aria-expanded={!collapsed}
            onClick={() => setCollapsed((c) => !c)}
            className="rounded-full border border-hairline px-3 py-1 font-sans text-xs uppercase tracking-[0.06em] text-faint transition-colors duration-150 ease-out hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring"
          >
            {collapsed ? 'show code' : 'hide code'}
          </button>
        </div>
      </header>

      {!collapsed && (
        <div className={reducedMotion ? undefined : 'animate-enter'}>
          <pre className="overflow-x-auto px-5 py-4 font-mono text-[13px] leading-relaxed text-ink">
            <code>
              {displayCode.length === 0 ? (
                <span className="text-faint">waiting for the first token...</span>
              ) : (
                lines.map((line, i) => (
                  // Index as key is safe here: lines only ever append or
                  // reset wholesale (code_delta appends text, run_retry
                  // resets code to ''), never reorder.
                  <div key={i}>
                    {highlightLine(line).map((token, j) => (
                      <span key={j} className={TOKEN_CLASS[token.type]}>
                        {token.text}
                      </span>
                    ))}
                    {i === lines.length - 1 && showCursor && (
                      <span aria-hidden="true" className="cursor-blink">
                        &#9615;
                      </span>
                    )}
                  </div>
                ))
              )}
            </code>
          </pre>
        </div>
      )}

      {showRetryInfo && (
        <div
          className={`border-t border-hairline bg-surface px-5 py-4 ${reducedMotion ? '' : 'animate-enter'}`}
        >
          {retryResolved ? (
            <p className="font-sans text-sm text-ink-strong">
              recovered after {attempts - 1} error{attempts - 1 === 1 ? '' : 's'}.
            </p>
          ) : (
            <p className="flex flex-wrap items-center gap-2 font-sans text-sm text-ink-strong">
              caught an error, fixing it...
              <span className="rounded-full border border-hairline px-2 py-0.5 font-mono text-[11px] text-muted">
                attempt {attempts}
              </span>
            </p>
          )}
          <button
            type="button"
            aria-expanded={tracebackOpen}
            onClick={() => setTracebackOpen((o) => !o)}
            className="mt-2 font-sans text-xs uppercase tracking-[0.06em] text-faint underline decoration-hairline underline-offset-4 transition-colors duration-150 ease-out hover:text-ink"
          >
            {tracebackOpen ? 'hide traceback' : 'show traceback'}
          </button>
          {tracebackOpen && (
            <pre className="mt-2 overflow-x-auto rounded-lg bg-surface-2 p-3 font-mono text-xs text-muted">
              {error}
            </pre>
          )}
        </div>
      )}

      {phase === 'failed' && (
        <div
          className={`border-t border-hairline bg-surface px-5 py-4 ${reducedMotion ? '' : 'animate-enter'}`}
        >
          <p className="font-sans text-sm text-ink-strong">failed: {error}</p>
        </div>
      )}
    </section>
  )
}

export default CodePanel
