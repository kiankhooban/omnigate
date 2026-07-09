import { useOmni } from '../state/useOmni'
import type { Phase } from '../state/useOmni'
import CodePanel from './CodePanel'
import FigureView from './FigureView'
import StatsReadout from './StatsReadout'
import Interpretation from './Interpretation'
import ControlPanel from './ControlPanel'
import HonestFailureNotice from './HonestFailureNotice'
import { isHonestFailure } from '../lib/honestFailure'

/**
 * `honestFailure` only changes the 'done' headline: a real execution crash
 * (phase === 'failed', after retries are exhausted) always reads "could not
 * finish" regardless of what `result` happens to contain, and mid-run
 * phases stay the calm "working on it" regardless -- honesty about content
 * only matters once there IS a finished, computed result to characterize.
 */
function phaseHeadline(phase: Phase, honestFailure: boolean): string {
  switch (phase) {
    case 'idle':
      return 'starting analysis...'
    case 'streaming_code':
    case 'running':
    case 'retrying':
    case 'controlling':
      return 'working on it'
    case 'done':
      return honestFailure ? 'could not answer that' : 'answered'
    case 'failed':
      return 'could not finish'
  }
}

/**
 * The result screen (Task 12 shell + Task 13 slots). Hosts the live code
 * panel + run status, the figure, the computed-stats readout, the
 * interpretation, and the negative-control sub-panel, all reading directly
 * off the `useOmni` store (see docs/DESIGN.md "The result view details").
 *
 * Task 14 fix (blank-screen flash): `run()` (useOmni.ts) resets `phase` back
 * to 'idle' as part of starting a run, and only the first SSE event (e.g.
 * `code_delta`) flips it away again -- on stage that gap is the code-gen
 * call's real time-to-first-token (1-3+ seconds), not instant. App.tsx
 * mounts this screen the instant `datasetId` is set, which is BEFORE that
 * first event, so this screen used to return null for that whole window and
 * read as broken. It no longer does: while phase is 'idle' the header still
 * renders (headline reads "starting analysis...", "new question" still
 * works to bail out) and a calm connecting indicator takes the live code
 * panel's place until the first `code_delta` lands and `CodePanel` takes
 * over. Mode-aware: the headline and every
 * slot below key off store fields that populate progressively as SSE
 * events arrive, so this reads correctly through every stage of a run
 * including a mid-run retry, not just the terminal done/failed states --
 * each slot below is independently gated on its own field being non-null
 * rather than on `phase`, since `result`/`figureB64`/`interpretation` can
 * each arrive before the run as a whole reaches `done`.
 *
 * Controls (Task 13 brief, plus Task 14's "back to Ask" addition): re-run
 * and download are page-level; show/hide code is intentionally NOT
 * duplicated here since CodePanel already owns that toggle, and figure
 * download is intentionally NOT duplicated here either since FigureView
 * already carries its own download affordance right next to the image it
 * downloads (a page-level copy would be visual clutter for the same one
 * action). Re-run needs the store to remember the last dataset/question
 * (`store.datasetId`/`store.question`, added in Task 13 alongside these
 * components) since the SSE contract itself has no "replay" event. "new
 * question" is always available once a run has started (any non-idle
 * phase) and just calls `store.reset()` -- App.tsx mounts AskScreen again
 * once `phase` goes back to 'idle', so this is the only way back to the
 * front door; it also cancels an in-flight stream (reset() aborts).
 *
 * Honest failure (Task 14; docs/SPEC.md section 7 and section 9 Test 2):
 * the run reaching `done` does not by itself mean the question was
 * answered -- the engine's compute-not-generate contract lets Claude report
 * "cannot compute" INSIDE a successfully-executed `result` dict rather than
 * failing the run. `isHonestFailure(result)` (lib/honestFailure.ts) detects
 * that content-level case generically; when true, StatsReadout is swapped
 * for HonestFailureNotice's calm "this dataset cannot answer that, here is
 * why" explanation, and the header headline says "could not answer that"
 * instead of "answered" -- both deliberately distinct from phase ===
 * 'failed' ("could not finish"), which is the separate real-execution-
 * crash-after-retries case CodePanel already renders on its own.
 *
 * Serious editorial system per DESIGN.md: navy/powder two-tone panels,
 * hairline frames, Newsreader display serif for the headline and the
 * interpretation, IBM Plex Mono for stats/code, no marker font and no
 * pastel card tints here (those are Ask-screen only).
 */
/**
 * Task 14 fix: the pre-first-token placeholder for the live code panel's
 * slot (see the "blank-screen flash" note on ResultScreen above). Same
 * panel shell as CodePanel (`rounded-2xl border border-hairline
 * bg-surface-2` with a matching header bar) so there is no layout jump the
 * instant `code_delta` swaps this out for the real panel. `animate-pulse`
 * is a plain Tailwind utility (no new dependency, no custom keyframes) and
 * is already reduced-motion-safe: index.css's global `prefers-reduced-
 * motion: reduce` rule collapses every animation's duration/iteration-count,
 * so under that setting the dot just sits at a fixed opacity instead of
 * pulsing, same pattern CodePanel's cursor-blink relies on.
 */
function ConnectingIndicator() {
  return (
    <section
      aria-label="Connecting"
      className="min-w-0 overflow-hidden rounded-2xl border border-hairline bg-surface-2"
    >
      <header className="flex flex-wrap items-center gap-3 border-b border-hairline bg-surface px-5 py-3">
        <span className="font-sans text-xs uppercase tracking-[0.06em] text-faint">
          Generated code
        </span>
        <span aria-live="polite" className="flex items-center gap-2 font-mono text-xs text-muted">
          <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-cool animate-pulse" />
          connecting...
        </span>
      </header>
      <p className="px-5 py-4 font-mono text-[13px] text-faint">waiting for the first token...</p>
    </section>
  )
}

function ResultScreen() {
  const phase = useOmni((s) => s.phase)
  const figureB64 = useOmni((s) => s.figureB64)
  const result = useOmni((s) => s.result)
  const interpretation = useOmni((s) => s.interpretation)
  const control = useOmni((s) => s.control)
  const datasetId = useOmni((s) => s.datasetId)
  const question = useOmni((s) => s.question)
  const run = useOmni((s) => s.run)
  const reset = useOmni((s) => s.reset)

  // True idle: no run has ever started (datasetId is null, e.g. this
  // component rendered standalone) -- stays blank, unlike the
  // datasetId-set-but-phase-still-idle window handled below.
  if (phase === 'idle' && datasetId === null) return null

  const honestFailure = isHonestFailure(result)
  const canRerun = (phase === 'done' || phase === 'failed') && datasetId !== null && question !== null
  const handleRerun = () => {
    if (datasetId !== null && question !== null) run(datasetId, question)
  }

  return (
    <div className="relative mx-auto flex w-full max-w-content flex-col gap-8 px-6 py-16 text-left">
      <header className="animate-enter flex flex-wrap items-end justify-between gap-4">
        <div className="flex flex-col gap-1">
          <p className="font-sans text-xs uppercase tracking-[0.06em] text-faint">OmniGate</p>
          <h1 className="font-display text-3xl text-ink-strong sm:text-4xl">
            {phaseHeadline(phase, honestFailure)}
          </h1>
        </div>

        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={reset}
            className="rounded-full border border-hairline px-4 py-1.5 font-sans text-xs uppercase tracking-[0.06em] text-faint transition-colors duration-150 ease-out hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring active:scale-[0.97]"
          >
            new question
          </button>

          {canRerun && (
            <button
              type="button"
              onClick={handleRerun}
              className="rounded-full border border-hairline px-4 py-1.5 font-sans text-xs uppercase tracking-[0.06em] text-faint transition-colors duration-150 ease-out hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring active:scale-[0.97]"
            >
              re-run
            </button>
          )}
        </div>
      </header>

      {/* min-w-0 on every track/child below: without it, the code panel's
          long unwrapped lines (white-space: pre) push the flex/grid item
          wider than its track instead of scrolling inside the pre's own
          overflow-x-auto, overflowing the viewport on narrow screens. */}
      <div className="grid min-w-0 gap-8 lg:grid-cols-[1.4fr_1fr] lg:items-start">
        <div className="flex min-w-0 flex-col gap-8">
          {/* Figure first, then the code that produced it -- above the
              code panel once populated. */}
          {figureB64 && <FigureView figureB64={figureB64} />}

          {phase === 'idle' ? <ConnectingIndicator /> : <CodePanel />}
        </div>

        <aside className="flex min-w-0 flex-col gap-8">
          {result && (honestFailure ? <HonestFailureNotice result={result} /> : <StatsReadout result={result} />)}

          {interpretation && <Interpretation text={interpretation} />}

          <ControlPanel control={control} />
        </aside>
      </div>
    </div>
  )
}

export default ResultScreen
