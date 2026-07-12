import { useEffect, useRef } from 'react'
import { useOmni } from '../state/useOmni'
import type { Phase } from '../state/useOmni'
import CodePanel from './CodePanel'
import FigureView from './FigureView'
import StatsReadout from './StatsReadout'
import Interpretation from './Interpretation'
import ControlPanel from './ControlPanel'
import HonestFailureNotice from './HonestFailureNotice'
import PriorTurnStrip from './PriorTurnStrip'
import RefineInput from './RefineInput'
import { isHonestFailure } from '../lib/honestFailure'
import { useReducedMotion } from '../lib/useReducedMotion'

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
 *
 * Task F3 (owner-confirmed "prior turns compact, active full" shape): this
 * screen now renders the whole conversational session as a thread, not just
 * one run. `turns` (completed prior turns, oldest first) render as
 * collapsed-by-default `PriorTurnStrip` rows ABOVE the block below -- the
 * original Task 12-14 body, untouched, which is and stays the ACTIVE turn's
 * live view. A persistent `RefineInput` is pinned below everything, calling
 * `store.refine()` to extend the thread with a new turn built on the prior
 * one. See useOmni.ts's `Turn`/`turns`/`refine`/`snapshotActiveTurn` for the
 * store side of this; this file only consumes that API, per the F3 brief's
 * hard constraint not to touch the store.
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
      className="min-w-0 overflow-hidden panel-inset"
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
  const turns = useOmni((s) => s.turns)
  const run = useOmni((s) => s.run)
  const reset = useOmni((s) => s.reset)
  const reducedMotion = useReducedMotion()
  const activeRef = useRef<HTMLDivElement>(null)

  // Auto-scroll the active turn into view whenever the thread grows (i.e. a
  // refine() just filed the prior active turn into `turns` and started a
  // fresh one). run()'s first turn also resets `turns` to `[]`, so this
  // effect only ever fires for the refine case -- there is nothing above a
  // first turn to scroll past. Instant under reduced motion per the brief.
  // `?.` on scrollIntoView itself (not just activeRef.current): jsdom, used
  // by every test in this repo, does not implement it at all, so this stays
  // a silent no-op in tests while behaving normally in real browsers.
  useEffect(() => {
    activeRef.current?.scrollIntoView?.({ behavior: reducedMotion ? 'auto' : 'smooth', block: 'start' })
  }, [turns.length, reducedMotion])

  // True idle: no run has ever started (datasetId is null, e.g. this
  // component rendered standalone) -- stays blank, unlike the
  // datasetId-set-but-phase-still-idle window handled below.
  if (phase === 'idle' && datasetId === null) return null

  const honestFailure = isHonestFailure(result)
  // Task F3: re-run is single-run-only (Task 14 behavior, unchanged) -- it
  // is HIDDEN once a thread exists (turns.length > 0) because run() clears
  // the whole thread, and re-running mid-thread would silently wipe prior
  // turns. The refine input below is the forward path inside a thread.
  const canRerun =
    (phase === 'done' || phase === 'failed') &&
    datasetId !== null &&
    question !== null &&
    turns.length === 0
  const handleRerun = () => {
    if (datasetId !== null && question !== null) run(datasetId, question)
  }

  return (
    <div className="relative mx-auto flex w-full max-w-content flex-col gap-8 px-6 py-16 text-left sm:px-10">
      {/* Top bar + editorial headline: same wordmark + controls axis and the
          same Garamond display-caps voice as the front door, so the workspace
          reads as the same product (the powder half of the two-tone system). */}
      <header className="animate-enter flex flex-col gap-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <span className="font-display text-2xl leading-none tracking-[0.02em] text-ink-strong">OmniGate</span>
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
        </div>
        <h1 className="display-caps font-display text-[clamp(2.5rem,5vw,3.75rem)] leading-[0.95] text-ink-strong">
          {phaseHeadline(phase, honestFailure)}
        </h1>
      </header>

      {/* Prior turns (Task F3): collapsed-by-default compact rows, oldest
          first, sitting above the active turn -- the owner-confirmed
          "prior turns compact, active full" shape. Each row's expand state
          is local (PriorTurnStrip), independent of the others and of the
          active turn below. */}
      {turns.length > 0 && (
        <div className="flex min-w-0 flex-col gap-3">
          {turns.map((turn, i) => (
            <PriorTurnStrip key={i} turn={turn} index={i} />
          ))}
        </div>
      )}

      {/* min-w-0 on every track/child below: without it, the code panel's
          long unwrapped lines (white-space: pre) push the flex/grid item
          wider than its track instead of scrolling inside the pre's own
          overflow-x-auto, overflowing the viewport on narrow screens. */}
      <div ref={activeRef} className="grid min-w-0 gap-8 lg:grid-cols-[1.4fr_1fr] lg:items-start">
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

      {/* Persistent refine input (Task F3): pinned at the foot of the
          thread, always rendered once a session has started (this point in
          the JSX is only reached once phase !== 'idle' || datasetId !==
          null). Its own gating (RefineInput.tsx) disables it while the
          active turn is running. */}
      <RefineInput />
    </div>
  )
}

export default ResultScreen
