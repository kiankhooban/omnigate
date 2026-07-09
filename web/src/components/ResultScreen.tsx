import { useOmni } from '../state/useOmni'
import type { Phase } from '../state/useOmni'
import CodePanel from './CodePanel'

function phaseHeadline(phase: Phase): string {
  switch (phase) {
    case 'idle':
      return ''
    case 'streaming_code':
    case 'running':
    case 'retrying':
    case 'controlling':
      return 'working on it'
    case 'done':
      return 'answered'
    case 'failed':
      return 'could not finish'
  }
}

/**
 * The result screen's shell (Task 12). Hosts the live code panel + run
 * status now; leaves clear, deliberately-empty slots for the figure, the
 * stats readout, the interpretation, and the negative-control panel, all
 * of which are Task 13's job (see docs/DESIGN.md "The result view
 * details"). The slots are comments rather than empty bordered boxes on
 * purpose: an empty hairline-framed panel would read as a broken UI in the
 * meantime, and Task 13 replaces each comment with its real component
 * reading the same store field named alongside it.
 *
 * Renders nothing while phase is 'idle' (no run has started yet -- Task 14
 * owns Ask -> Result routing/mounting). Mode-aware: the headline and the
 * code panel underneath both key off `phase`, so this shell reads
 * correctly through every stage of a run including a mid-run retry, not
 * just the terminal done/failed states.
 *
 * Serious editorial system per DESIGN.md: navy/powder two-tone panels,
 * hairline frames, Newsreader display serif for the headline, no marker
 * font and no pastel card tints here (those are Ask-screen only).
 */
function ResultScreen() {
  const phase = useOmni((s) => s.phase)

  if (phase === 'idle') return null

  return (
    <div className="relative mx-auto flex w-full max-w-content flex-col gap-8 px-6 py-16 text-left">
      <header className="animate-enter flex flex-col gap-1">
        <p className="font-sans text-xs uppercase tracking-[0.06em] text-faint">OmniGate</p>
        <h1 className="font-display text-3xl text-ink-strong sm:text-4xl">
          {phaseHeadline(phase)}
        </h1>
      </header>

      {/* min-w-0 on every track/child below: without it, the code panel's
          long unwrapped lines (white-space: pre) push the flex/grid item
          wider than its track instead of scrolling inside the pre's own
          overflow-x-auto, overflowing the viewport on narrow screens. */}
      <div className="grid min-w-0 gap-8 lg:grid-cols-[1.4fr_1fr] lg:items-start">
        <div className="flex min-w-0 flex-col gap-8">
          {/* Task 13 -- FigureView: the executor's PNG (store.figureB64),
              large, hairline frame, downloadable. Lives above the code
              panel once populated: figure first, then the work that
              produced it. */}

          <CodePanel />
        </div>

        <aside className="flex min-w-0 flex-col gap-8">
          {/* Task 13 -- StatsReadout: store.result rendered as a clean mono
              key/value block, headline number highlighted. */}

          {/* Task 13 -- Interpretation: serif headline + Inter body (2-3
              sentences), tiny tracked "INTERPRETATION" label. Reads
              store.interpretation. */}

          {/* Task 13 -- negative-control panel: store.control
              (result/figureB64/failedReason), the label-permutation
              falsification check from Task 7. */}
        </aside>
      </div>
    </div>
  )
}

export default ResultScreen
