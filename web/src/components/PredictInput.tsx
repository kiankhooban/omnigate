import { useId, useState, type FormEvent } from 'react'
import { usePredict } from '../state/usePredict'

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
 * The Predict front door (Task C4): a marker hero question, one text
 * input, and a black pill CTA -- no dataset picker, since predict runs
 * against the atlas rather than a chosen dataset. Mirrors AskScreen's
 * input/pill styling (rounded hairline field, `focus-within:border-ink`,
 * `bg-cta` pill) so the two front-door modes read as the same product.
 */
function PredictInput() {
  const [query, setQuery] = useState('')
  const inputId = useId()
  const predict = usePredict((s) => s.predict)

  const canPredict = query.trim().length > 0

  function handleSubmit(e: FormEvent) {
    e.preventDefault()
    if (!canPredict) return
    predict(query.trim())
  }

  return (
    <div className="flex w-full max-w-2xl flex-col items-center gap-10">
      <h1 className="max-w-2xl animate-enter text-balance font-marker text-[clamp(2.75rem,7vw,4.5rem)] leading-[1.05] text-ink-strong">
        what if you perturb...?
      </h1>

      <form
        className="flex w-full max-w-2xl flex-col items-center gap-6 animate-enter"
        style={{ animationDelay: '80ms' }}
        onSubmit={handleSubmit}
      >
        <label htmlFor={inputId} className="sr-only">
          Describe a perturbation to predict
        </label>
        <div className="flex w-full items-center gap-3 rounded-2xl border border-hairline bg-surface px-5 py-4 transition-colors duration-150 ease-out focus-within:border-ink">
          <input
            id={inputId}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="e.g. knock out JAK1"
            className="w-full bg-transparent font-sans text-base text-ink placeholder:text-faint focus:outline-none"
          />
        </div>

        <button
          type="submit"
          disabled={!canPredict}
          className="mt-4 inline-flex items-center gap-2 rounded-full bg-cta px-7 py-3.5 font-sans text-sm font-medium text-bg transition-transform duration-150 ease-out active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring focus-visible:ring-offset-2 focus-visible:ring-offset-bg disabled:cursor-not-allowed disabled:opacity-40"
        >
          Predict effect
          <ArrowIcon className="h-4 w-4" />
        </button>
      </form>
    </div>
  )
}

export default PredictInput
