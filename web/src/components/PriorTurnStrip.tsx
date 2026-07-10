import { useState } from 'react'
import type { Turn } from '../state/useOmni'
import TurnView from './TurnView'

interface PriorTurnStripProps {
  turn: Turn
  index: number
}

/**
 * One row of the "prior turns compact, active full" thread shape
 * (Task F3, owner-confirmed visual). Collapsed by default: a single line
 * with a small marker, the turn's question (truncated if long), and a
 * `[view]`/`[hide]` toggle on the right. Clicking the toggle expands the row
 * IN PLACE into that turn's full read-only snapshot (`TurnView`) -- expand
 * state is local to this row, so multiple prior turns can be open at once
 * independently of each other and of the active turn below them.
 *
 * The whole row is one `<button>` (not just the `[view]` text) so the
 * entire strip is a single, generously-sized click/tap target, with
 * `aria-expanded` carrying the toggle state for assistive tech.
 */
function PriorTurnStrip({ turn, index }: PriorTurnStripProps) {
  const [expanded, setExpanded] = useState(false)

  return (
    <div className="min-w-0 overflow-hidden rounded-2xl border border-hairline bg-surface">
      <button
        type="button"
        aria-expanded={expanded}
        onClick={() => setExpanded((e) => !e)}
        className="flex w-full min-w-0 items-center gap-3 px-5 py-3 text-left transition-colors duration-150 ease-out hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring"
      >
        <span aria-hidden="true" className="shrink-0 font-mono text-sm text-faint">
          &rsaquo;
        </span>
        <span className="min-w-0 flex-1 truncate font-sans text-sm text-ink">
          {/* `{' '}` (not just JSX whitespace, which gets trimmed across the
              line break) so the accessible name and any copy-pasted text
              actually have a space between "Q1" and the question -- CSS
              margin alone only creates a visual gap, not a text-node one. */}
          <span className="mr-2 font-mono text-xs text-faint">{`Q${index + 1}`}</span>{' '}
          {turn.question}
        </span>
        <span className="shrink-0 font-sans text-xs uppercase tracking-[0.06em] text-faint">
          {expanded ? '[hide]' : '[view]'}
        </span>
      </button>

      {expanded && (
        <div className="animate-enter border-t border-hairline px-5 py-6">
          <TurnView turn={turn} />
        </div>
      )}
    </div>
  )
}

export default PriorTurnStrip
