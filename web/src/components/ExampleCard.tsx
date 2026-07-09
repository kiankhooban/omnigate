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

const TINT_BG: Record<CardTint, string> = {
  blue: 'bg-card-blue',
  peach: 'bg-card-peach',
  green: 'bg-card-green',
  purple: 'bg-card-purple',
}

/**
 * One floating pastel example-query card (Kinetic personality layer, Task 10).
 * A real <button> so the card is keyboard-operable; clicking lifts the
 * question up to AskScreen via onSelect, which seeds the command input.
 * The optional handwritten annotation is decorative (aria-hidden) -- Caveat
 * is used ONLY here and the Ask-screen hero, per DESIGN.md's font-scoping
 * rule, and callers cap the annotation count at 1-2 per screen.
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
          className={`w-full rounded-2xl ${TINT_BG[tint]} px-4 py-3.5 text-left transition-transform duration-150 ease-out hover:-translate-y-0.5 active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring focus-visible:ring-offset-2 focus-visible:ring-offset-bg`}
          style={{ boxShadow: '0 10px 26px -16px oklch(0.33 0.12 264 / 0.22)' }}
        >
          <span className="block font-sans text-[10px] font-semibold uppercase tracking-[0.08em] text-faint">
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
