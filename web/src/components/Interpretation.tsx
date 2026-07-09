/**
 * Splits the engine's 2-3 sentence `interpretation` string into a one-line
 * headline (the first sentence: "the answer in one line" per DESIGN.md) and
 * a body (whatever sentences follow). This is a display-only split of text
 * Claude already generated -- no new prose is written here, and if the text
 * has no sentence-ending punctuation the whole string is used as the
 * headline with an empty body rather than guessing.
 */
function splitInterpretation(text: string): { headline: string; body: string } {
  const trimmed = text.trim()
  const match = trimmed.match(/^(.+?[.!?])(\s+([\s\S]*))?$/)
  if (!match) return { headline: trimmed, body: '' }
  return { headline: match[1], body: (match[3] ?? '').trim() }
}

interface InterpretationProps {
  text: string
}

/**
 * The interpretation slot (Task 13): a serif display headline (Newsreader,
 * the one-line answer) + Inter body, under a tiny tracked "Interpretation"
 * label. Per DESIGN.md, this is the ONLY place model prose appears in the
 * result view -- it sits directly beside the computed StatsReadout/
 * FigureView so the prose stays visually grounded next to the numbers that
 * back it, rather than floating free.
 */
function Interpretation({ text }: InterpretationProps) {
  const { headline, body } = splitInterpretation(text)

  return (
    <section aria-label="Interpretation" className="rounded-2xl border border-hairline bg-surface p-6">
      <p className="font-sans text-xs uppercase tracking-[0.06em] text-faint">Interpretation</p>
      <h2 className="mt-2 text-balance font-display text-2xl leading-snug text-ink-strong sm:text-3xl">
        {headline}
      </h2>
      {body && <p className="mt-3 font-sans text-sm leading-relaxed text-muted">{body}</p>}
    </section>
  )
}

export default Interpretation
