import { useId, useState, type FormEvent } from 'react'
import DatasetPicker from './DatasetPicker'
import ExampleCard, { type CardTint } from './ExampleCard'
import { useOmni } from '../state/useOmni'

function MagnifierIcon({ className }: { className?: string }) {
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
      <circle cx="11" cy="11" r="7" />
      <line x1="21" y1="21" x2="16.65" y2="16.65" />
    </svg>
  )
}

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

interface ExampleQuestion {
  id: string
  tint: CardTint
  label: string
  question: string
}

/**
 * The four example-query cards. Every question is real and answerable against
 * the default papalexi (immune/CRISPR-perturbation) dataset. Clicking one
 * lifts its question into the command input via setQuery.
 */
const EXAMPLE_QUESTIONS: ExampleQuestion[] = [
  {
    id: 'interferon',
    tint: 'blue',
    label: 'Perturbation',
    question: 'Which knockout most reduces the interferon response?',
  },
  {
    id: 'cluster',
    tint: 'peach',
    label: 'Clustering',
    question: 'Cluster the cells and find the odd population.',
  },
  {
    id: 'stat2',
    tint: 'green',
    label: 'Diff expression',
    question: 'Which genes separate STAT2 knockout from control?',
  },
  {
    id: 'markers',
    tint: 'purple',
    label: 'Marker genes',
    question: 'Show the top marker genes per cluster.',
  },
]

/**
 * The Ask screen: OmniGate's front door (Analyze mode), IWC redesign. The
 * whole front door commits to the deep-navy ground (provided by FrontDoor in
 * App.tsx, with the real-cell cloud behind it). This screen is the content on
 * that navy: a big Fraunces caps headline in light on the navy, then the
 * command input, dataset picker, CTA, and frosted example cards as the light
 * panels floating on it. Submitting calls the useOmni store's run().
 */
function AskScreen() {
  const [query, setQuery] = useState('')
  const [datasetId, setDatasetId] = useState<string | null>(null)
  const inputId = useId()
  const run = useOmni((s) => s.run)

  const canRun = query.trim().length > 0 && datasetId !== null

  function handleSubmit(e: FormEvent) {
    e.preventDefault()
    if (!canRun || !datasetId) return
    run(datasetId, query.trim())
  }

  return (
    <div className="relative flex w-full max-w-4xl flex-col items-start gap-9">
      {/* Hero: light ITC Garamond caps on the aurora, left-aligned on a strong
          editorial axis (IWC pushes headlines off dead-center, leaving open
          negative space to the right). The literal text stays lowercase
          (display-caps uppercases it in CSS) so the accessible name / tests
          read "what do you want to know?" unchanged. */}
      <div className="animate-headline flex flex-col items-start gap-4 text-left">
        <p className="font-sans text-[11px] uppercase tracking-[0.24em] on-navy-faint">
          <span className="accent-on-navy">01</span>
          <span className="mx-2 opacity-50">/</span>
          OmniGate · ask your data
        </p>
        <h1 className="display-caps on-navy font-display text-[clamp(3rem,8.5vw,6rem)] font-medium leading-[0.92]">
          what do you want to know?
        </h1>
        <p className="font-marker text-2xl leading-none on-navy-muted">ask your real data anything</p>
      </div>

      {/* Command area: light/frosted panels floating on the aurora, left-aligned
          to the same editorial axis as the hero. */}
      <form
        className="animate-enter flex w-full max-w-2xl flex-col items-start gap-6"
        style={{ animationDelay: '160ms' }}
        onSubmit={handleSubmit}
      >
        <label htmlFor={inputId} className="sr-only">
          Your question about the data
        </label>
        <div className="frost flex w-full items-center gap-3 rounded-2xl px-5 py-4 transition-[border-color] duration-150 ease-out focus-within:border-ink">
          <MagnifierIcon className="h-5 w-5 shrink-0 text-accent-blue" />
          <input
            id={inputId}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="e.g. which knockout kills the interferon response?"
            className="w-full bg-transparent font-sans text-base text-ink placeholder:text-faint focus:outline-none"
          />
        </div>

        <DatasetPicker value={datasetId} onChange={setDatasetId} />

        <button
          type="submit"
          disabled={!canRun}
          className="mt-2 inline-flex items-center gap-2 rounded-full bg-bg px-7 py-3.5 font-sans text-sm font-semibold text-ink-strong shadow-[0_18px_44px_-20px_oklch(0.1_0.05_260_/_0.8)] transition-transform duration-150 ease-out hover:-translate-y-0.5 active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:oklch(0.8_0.1_240)] disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:translate-y-0"
        >
          Run analysis
          <ArrowIcon className="h-4 w-4" />
        </button>
      </form>

      {/* Example queries: a tidy grid of frosted cards floating on the navy. */}
      <div className="grid w-full max-w-2xl grid-cols-1 gap-4 sm:grid-cols-2">
        {EXAMPLE_QUESTIONS.map((ex, i) => (
          <ExampleCard
            key={ex.id}
            tint={ex.tint}
            label={ex.label}
            question={ex.question}
            onSelect={setQuery}
            className="animate-card-enter w-full"
            style={{ animationDelay: `${200 + i * 60}ms` }}
          />
        ))}
      </div>
    </div>
  )
}

export default AskScreen
