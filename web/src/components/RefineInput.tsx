import { useId, useState, type FormEvent } from 'react'
import { useOmni } from '../state/useOmni'

function ArrowIcon({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      <circle cx="12" cy="12" r="9" />
      <path d="M9 8l4 4-4 4" />
    </svg>
  )
}

/**
 * The persistent free-text refine input pinned at the bottom of the thread
 * (Task F3, PLAN.md Phase F). Mirrors AskScreen's command-input treatment
 * (rounded hairline field, generous padding, `focus-within:border-ink`) and
 * its black/ink pill CTA idiom (`bg-cta` circular button), scaled to an
 * inline row since this sits at the foot of an already-long result thread
 * rather than the app's front door.
 *
 * Gating (brief, binding): enabled only once the active turn is settled
 * (`phase === 'done' || 'failed'`) -- `refine()` has nothing coherent to
 * build on top of mid-run, and submitting while a stream is in flight would
 * race it. The field itself is disabled (not just the submit button) while
 * running, with the placeholder swapping to a calm "analysis running..."
 * hint rather than a blocking error. A whitespace-only instruction is also
 * rejected -- `refine()` would happily open a stream for it, but there is
 * nothing for the engine to act on.
 */
function RefineInput() {
  const [value, setValue] = useState('')
  const inputId = useId()
  const phase = useOmni((s) => s.phase)
  const refine = useOmni((s) => s.refine)

  const settled = phase === 'done' || phase === 'failed'
  const trimmed = value.trim()
  const canSubmit = settled && trimmed.length > 0

  function handleSubmit(e: FormEvent) {
    e.preventDefault()
    if (!canSubmit) return
    refine(trimmed)
    setValue('')
  }

  return (
    <form
      onSubmit={handleSubmit}
      className="flex w-full items-center gap-3 rounded-2xl border border-hairline bg-surface px-5 py-4 transition-colors duration-150 ease-out focus-within:border-ink"
    >
      <label htmlFor={inputId} className="sr-only">
        Refine this analysis
      </label>
      <input
        id={inputId}
        type="text"
        value={value}
        onChange={(e) => setValue(e.target.value)}
        disabled={!settled}
        placeholder={settled ? 'refine this analysis, e.g. redo on log dose' : 'analysis running...'}
        className="w-full min-w-0 bg-transparent font-sans text-sm text-ink placeholder:text-faint focus:outline-none disabled:cursor-not-allowed"
      />
      <button
        type="submit"
        disabled={!canSubmit}
        aria-label="Submit refinement"
        className="inline-flex shrink-0 items-center justify-center rounded-full bg-cta p-2.5 text-bg transition-transform duration-150 ease-out active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring focus-visible:ring-offset-2 focus-visible:ring-offset-bg disabled:cursor-not-allowed disabled:opacity-40"
      >
        <ArrowIcon className="h-4 w-4" />
      </button>
    </form>
  )
}

export default RefineInput
