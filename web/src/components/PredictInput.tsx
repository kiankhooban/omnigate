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
    <div className="flex w-full max-w-4xl flex-col items-start gap-8">
      {/* Light ITC Garamond caps hero on the aurora, left-aligned on the same
          editorial axis as AskScreen. The literal text stays lowercase for the
          accessible name / tests. */}
      <div className="animate-headline flex flex-col items-start gap-4 text-left">
        <p className="font-sans text-[11px] uppercase tracking-[0.24em] on-navy-faint">
          <span className="accent-on-navy">02</span>
          <span className="mx-2 opacity-50">/</span>
          OmniGate · predict &amp; audit
        </p>
        <h1 className="display-caps on-navy font-display text-[clamp(3rem,8.5vw,6rem)] leading-[0.92]">
          what if you perturb...?
        </h1>
        {/* Purpose line: users landed here with no idea what Predict does. */}
        <p className="max-w-xl font-sans text-[15px] leading-relaxed on-navy-muted">
          Name a knockout or drug OmniGate has never measured. It predicts the effect by blending
          real expression signatures from the closest perturbations it <em className="not-italic accent-on-navy">has</em> measured,
          then shows how well that method holds up.
        </p>
      </div>

      <form
        className="animate-enter flex w-full max-w-2xl flex-col items-start gap-5"
        style={{ animationDelay: '160ms' }}
        onSubmit={handleSubmit}
      >
        <label htmlFor={inputId} className="sr-only">
          Describe a perturbation to predict
        </label>
        <div className="frost flex w-full items-center gap-3 rounded-2xl px-5 py-4 transition-[border-color] duration-150 ease-out focus-within:border-ink">
          <input
            id={inputId}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="e.g. knock out JAK1"
            className="w-full bg-transparent font-sans text-base text-ink placeholder:text-faint focus:outline-none"
          />
        </div>

        {/* Example prompts so users know what to type. */}
        <div className="flex flex-wrap items-center justify-center gap-2">
          <span className="font-sans text-[11px] uppercase tracking-[0.14em] on-navy-faint">Try</span>
          {['knock out JAK1', 'knock out STAT1', 'add dexamethasone'].map((ex) => (
            <button
              key={ex}
              type="button"
              onClick={() => setQuery(ex)}
              className="frost rounded-full px-3.5 py-1.5 font-sans text-[13px] text-ink-strong transition-transform duration-150 ease-out hover:-translate-y-0.5 active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring"
            >
              {ex}
            </button>
          ))}
        </div>

        <button
          type="submit"
          disabled={!canPredict}
          className="mt-2 inline-flex items-center gap-2 rounded-full bg-bg px-7 py-3.5 font-sans text-sm font-semibold text-ink-strong shadow-[0_18px_44px_-20px_oklch(0.1_0.05_260_/_0.8)] transition-transform duration-150 ease-out hover:-translate-y-0.5 active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:oklch(0.8_0.1_240)] disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:translate-y-0"
        >
          Predict effect
          <ArrowIcon className="h-4 w-4" />
        </button>
      </form>
    </div>
  )
}

export default PredictInput
