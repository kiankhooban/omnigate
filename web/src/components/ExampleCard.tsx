import type { CSSProperties } from 'react'

export type CardTint = 'blue' | 'peach' | 'green' | 'purple'

interface ExampleCardProps {
  tint: CardTint
  label: string
  question: string
  annotation?: string
  annotationClassName?: string
  className?: string
  style?: CSSProperties
  onSelect: (question: string) => void
}

// The pastel tints now survive only as a small accent dot per card (IWC
// redesign): the card body itself is frosted powder glass, and the dot keeps
// a whisper of the original Kinetic colour-coding without tinting the panel.
const TINT_DOT: Record<CardTint, string> = {
  blue: 'var(--accent-blue)',
  peach: 'oklch(0.68 0.12 60)',
  green: 'oklch(0.62 0.1 150)',
  purple: 'oklch(0.6 0.1 300)',
}

/**
 * One floating example-query card. IWC redesign: a frosted-glass panel (was
 * a solid pastel tint) with a tiny tint dot beside its tracked label. A real
 * <button> so the card is keyboard-operable; clicking lifts the question up
 * to AskScreen via onSelect, which seeds the command input. The optional
 * handwritten annotation is decorative (aria-hidden) -- Caveat is used ONLY
 * here and the Ask-screen marker note, per DESIGN.md's font-scoping rule,
 * and callers cap the annotation count at 1-2 per screen.
 */
function ExampleCard({
  tint,
  label,
  question,
  annotation,
  annotationClassName = '',
  className = '',
  style,
  onSelect,
}: ExampleCardProps) {
  return (
    <div className={`relative z-0 ${className}`} style={style}>
      {/* Idle drift wrapper: separate element from the scale/opacity entrance
          animation on the parent, so the two transforms never collide. Under
          prefers-reduced-motion the global rule (index.css) forces this
          infinite animation to a single ~instant iteration -- no visible
          drift. */}
      <div className="animate-card-drift">
        <button
          type="button"
          onClick={() => onSelect(question)}
          draggable
          onDragStart={(e) => {
            e.dataTransfer.setData('text/plain', question)
            e.dataTransfer.effectAllowed = 'copy'
          }}
          className="frost w-full cursor-grab rounded-2xl px-4 py-3.5 text-left transition-transform duration-150 ease-out hover:-translate-y-0.5 active:scale-[0.97] active:cursor-grabbing focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring focus-visible:ring-offset-2 focus-visible:ring-offset-bg"
        >
          <span className="flex items-center gap-1.5 font-sans text-[10px] font-semibold uppercase tracking-[0.1em] text-faint">
            <span
              aria-hidden="true"
              className="inline-block h-1.5 w-1.5 shrink-0 rounded-full"
              style={{ background: TINT_DOT[tint] }}
            />
            {label}
          </span>
          <span className="mt-1.5 block font-sans text-sm leading-snug text-ink-strong">
            {question}
          </span>
        </button>

        {annotation && (
          <span
            aria-hidden="true"
            className={`pointer-events-none absolute whitespace-nowrap font-marker text-xl leading-none text-ink ${annotationClassName}`}
          >
            {annotation}
          </span>
        )}
      </div>
    </div>
  )
}

export default ExampleCard
