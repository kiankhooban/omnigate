import { useEffect, useId, useRef, useState, type FormEvent } from 'react'
import { usePredict } from '../state/usePredict'
import { useRotatingPlaceholder } from '../lib/useRotatingPlaceholder'
import { fetchAtlas, type AtlasSummary } from '../lib/api'

// Display names for the atlas source dataset ids (from atlas.json meta).
const DATASET_NAMES: Record<string, string> = {
  papalexi: 'Papalexi',
  sciplex2: 'sci-Plex2',
  adamson: 'Adamson',
}

// Perturbations the empty box cycles through so a first-timer sees the shape of
// a valid entry. Index 0 keeps the original single example (deterministic).
const PLACEHOLDER_PERTURBATIONS = [
  'knock out JAK1',
  'add dexamethasone',
  'knock out STAT1',
  'knock out TP53',
]

// A slightly wider pool than the visible "Try" chips, for the Surprise button.
const SURPRISE_PERTURBATIONS = [
  'knock out JAK1',
  'knock out STAT1',
  'knock out IRF1',
  'add dexamethasone',
  'knock out TP53',
  'add nutlin',
]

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
  const inputRef = useRef<HTMLInputElement>(null)
  const predict = usePredict((s) => s.predict)

  const canPredict = query.trim().length > 0
  const placeholder = useRotatingPlaceholder(PLACEHOLDER_PERTURBATIONS, query.trim().length === 0)

  // What Predict actually reasons from -- surfaced because it is NOT the Analyze
  // dataset picker and was invisible until now. Progressive enhancement: if the
  // fetch fails, the note simply doesn't render (never blocks the input).
  const [atlas, setAtlas] = useState<AtlasSummary | null>(null)
  useEffect(() => {
    const controller = new AbortController()
    fetchAtlas(controller.signal)
      .then(setAtlas)
      .catch(() => {
        /* note is optional; ignore fetch/abort errors */
      })
    return () => controller.abort()
  }, [])

  function handleSubmit(e: FormEvent) {
    e.preventDefault()
    if (!canPredict) return
    predict(query.trim())
  }

  // Tapping a "Try" chip fills AND focuses the box (parity with AskScreen).
  function handleChip(example: string) {
    setQuery(example)
    inputRef.current?.focus()
  }

  // "Surprise me": pick a random perturbation and predict it immediately -- the
  // lowest-friction path to a first result.
  function handleSurprise() {
    const pick = SURPRISE_PERTURBATIONS[Math.floor(Math.random() * SURPRISE_PERTURBATIONS.length)]
    setQuery(pick)
    predict(pick)
  }

  return (
    <div className="flex w-full max-w-4xl flex-col items-start gap-8">
      {/* Light ITC Garamond caps hero on the aurora, left-aligned on the same
          editorial axis as AskScreen. The literal text stays lowercase for the
          accessible name / tests. */}
      <div className="animate-headline flex flex-col items-start gap-4 text-left">
        <h1 className="display-caps on-navy font-display text-[clamp(3rem,8.5vw,6rem)] leading-[0.92]">
          what if you perturb...?
        </h1>
        {/* Purpose line: users landed here with no idea what Predict does.
            Set in the Caveat marker font to match AskScreen's "ask your real
            data anything" note. */}
        <p className="max-w-2xl font-marker text-2xl leading-snug on-navy-muted">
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
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={`e.g. ${placeholder}`}
            className="w-full bg-transparent font-sans text-base text-ink placeholder:text-faint focus:outline-none"
          />
        </div>

        {/* What Predict reasons from (mirrors the Analyze dataset caption).
            Data-driven from the real atlas, so it can't drift from the truth. */}
        {atlas && (
          <p aria-live="polite" className="max-w-2xl font-sans text-[12px] leading-relaxed on-navy-faint">
            Reasons from a fixed reference atlas of {atlas.n} measured perturbations (not the Analyze
            datasets):{' '}
            {atlas.domains.map((d) => `${d.count} ${d.domain}`).join(', ')}, blended from{' '}
            {atlas.datasets.map((id) => DATASET_NAMES[id] ?? id).join(' + ')}. Entries near these
            domains predict best.
          </p>
        )}

        {/* Example prompts so users know what to type; tapping fills + focuses. */}
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-sans text-[11px] uppercase tracking-[0.14em] on-navy-faint">Try</span>
          {['knock out JAK1', 'knock out STAT1', 'add dexamethasone'].map((ex) => (
            <button
              key={ex}
              type="button"
              onClick={() => handleChip(ex)}
              className="frost rounded-full px-3.5 py-1.5 font-sans text-[13px] text-ink-strong transition-transform duration-150 ease-out hover:-translate-y-0.5 active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring"
            >
              {ex}
            </button>
          ))}
        </div>

        <div className="mt-2 flex flex-wrap items-center gap-3">
          <button
            type="submit"
            disabled={!canPredict}
            className="inline-flex items-center gap-2 rounded-full bg-bg px-7 py-3.5 font-sans text-sm font-semibold text-ink-strong shadow-[0_18px_44px_-20px_oklch(0.1_0.05_260_/_0.8)] transition-transform duration-150 ease-out hover:-translate-y-0.5 active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:oklch(0.8_0.1_240)] disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:translate-y-0"
          >
            Predict effect
            <ArrowIcon className="h-4 w-4" />
          </button>
          {/* Zero-friction first result for the unsure visitor. */}
          <button
            type="button"
            onClick={handleSurprise}
            className="inline-flex items-center gap-2 rounded-full border border-[color:oklch(0.8_0.06_260_/_0.5)] px-5 py-3.5 font-sans text-sm font-medium on-navy transition-colors duration-150 ease-out hover:border-[color:oklch(0.85_0.06_260)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring active:scale-[0.97]"
          >
            Surprise me
          </button>
        </div>
      </form>
    </div>
  )
}

export default PredictInput
