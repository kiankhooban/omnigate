import { honestFailureReason } from '../lib/honestFailure'

interface HonestFailureNoticeProps {
  result: Record<string, unknown>
}

/**
 * The honest-failure state (Task 14; docs/SPEC.md section 7 and section 9
 * Test 2). The run reached `done` -- the code executed, a labeled fallback
 * figure was drawn (still rendered by FigureView above/beside this in
 * ResultScreen) and the code that ran is still shown (CodePanel) -- but the
 * computed `result` itself says the question could not be answered.
 *
 * ResultScreen renders this INSTEAD OF StatsReadout when
 * `isHonestFailure(result)` is true, rather than letting the raw
 * error/note fields render as if they were a stats table: a calm,
 * plain-English "this dataset cannot answer that" explanation. Deliberately
 * styled like Interpretation (serif headline, Inter body, tracked label) --
 * NOT like the phase === 'failed' banner in CodePanel (a real post-retry
 * execution crash) -- so a done-but-honest-failure result reads as calm and
 * distinct from a crash, per DESIGN.md's "never fabricate, never crash"
 * honesty guardrail.
 */
function HonestFailureNotice({ result }: HonestFailureNoticeProps) {
  const reason = honestFailureReason(result)

  return (
    <section
      aria-label="Could not compute"
      className="rounded-2xl border border-hairline bg-surface p-6"
    >
      <p className="font-sans text-xs uppercase tracking-[0.06em] text-faint">Could not compute</p>
      <h2 className="mt-2 text-balance font-display text-2xl leading-snug text-ink-strong sm:text-3xl">
        This dataset cannot answer that.
      </h2>
      <p className="mt-3 font-sans text-sm leading-relaxed text-muted">{reason}</p>
      <p className="mt-4 font-sans text-xs text-faint">
        The code still ran on the real data and produced the labeled figure below, honestly,
        instead of a fabricated result.
      </p>
    </section>
  )
}

export default HonestFailureNotice
