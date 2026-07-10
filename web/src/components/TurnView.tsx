import { useState } from 'react'
import type { Turn } from '../state/useOmni'
import FigureView from './FigureView'
import StatsReadout from './StatsReadout'
import HonestFailureNotice from './HonestFailureNotice'
import Interpretation from './Interpretation'
import ControlPanel from './ControlPanel'
import { highlightLine, type TokenType } from '../lib/highlightPython'
import { isHonestFailure } from '../lib/honestFailure'

const TOKEN_CLASS: Record<TokenType, string> = {
  keyword: 'text-ink-strong font-medium',
  string: 'text-accent-blue',
  comment: 'italic text-faint',
  number: 'text-muted',
  plain: '',
}

/**
 * The read-only code block for a PRIOR turn's snapshot (Task F3). Deliberately
 * NOT the live `CodePanel`: that component is store-bound to the ACTIVE turn
 * (run-status line, retry banner, blinking cursor) and none of that applies
 * to a finished snapshot with no live cursor or run-status to show. This
 * reuses the same `highlightLine` tokenizer and token->class mapping so the
 * syntax coloring matches, but the chrome around it is a plain collapsible
 * `<pre>` -- collapsed by default per the brief, since a prior turn's code is
 * secondary to its result once the turn is no longer active. The "ran on
 * real data" chip is the same trust signal `CodePanel` carries, since this
 * snapshot's code really did execute -- it just isn't running now.
 */
function StaticCodeBlock({ code }: { code: string }) {
  const [collapsed, setCollapsed] = useState(true)
  const lines = code.split('\n')

  return (
    <div className="min-w-0 overflow-hidden rounded-2xl border border-hairline bg-surface-2">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-hairline bg-surface px-5 py-3">
        <span className="font-sans text-xs uppercase tracking-[0.06em] text-faint">Code</span>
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
      </div>

      {!collapsed && (
        <pre className="overflow-x-auto px-5 py-4 font-mono text-[13px] leading-relaxed text-ink">
          <code>
            {lines.map((line, i) => (
              // Index as key is safe: a snapshot's code is a fixed, final
              // string that never mutates or reorders once the turn lands
              // in `turns`.
              <div key={i}>
                {highlightLine(line).map((token, j) => (
                  <span key={j} className={TOKEN_CLASS[token.type]}>
                    {token.text}
                  </span>
                ))}
              </div>
            ))}
          </code>
        </pre>
      )}
    </div>
  )
}

interface TurnViewProps {
  turn: Turn
}

/**
 * Read-only rendering of one completed `Turn` snapshot (Task F3), used by
 * `PriorTurnStrip` when a prior turn is expanded. Reuses every already
 * prop-driven result-view component verbatim (FigureView/StatsReadout/
 * HonestFailureNotice/Interpretation/ControlPanel) so a prior turn's trust
 * surfaces -- its own code, its own computed stats, its own honest-failure
 * path, its own negative control -- are exactly the same components the
 * active turn uses, just fed a frozen snapshot instead of the live store.
 * Nothing here re-derives or re-synthesizes a number: every value comes
 * straight off `turn`, which is itself a value the backend computed at the
 * time this turn was active (see `snapshotActiveTurn` in useOmni.ts).
 *
 * Layout mirrors ResultScreen's active-turn grid (figure+code left,
 * stats/interpretation/control right) at a smaller scale, so an expanded
 * prior turn reads as a compact rerun of the same result view rather than a
 * different UI.
 */
function TurnView({ turn }: TurnViewProps) {
  const honestFailure = isHonestFailure(turn.result)

  return (
    <div className="grid min-w-0 gap-6 lg:grid-cols-[1.4fr_1fr] lg:items-start">
      <div className="flex min-w-0 flex-col gap-6">
        {turn.figureB64 && <FigureView figureB64={turn.figureB64} />}
        <StaticCodeBlock code={turn.code} />
      </div>

      <div className="flex min-w-0 flex-col gap-6">
        {turn.result &&
          (honestFailure ? (
            <HonestFailureNotice result={turn.result} />
          ) : (
            <StatsReadout result={turn.result} />
          ))}

        {turn.interpretation && <Interpretation text={turn.interpretation} />}

        <ControlPanel control={turn.control} />
      </div>
    </div>
  )
}

export default TurnView
