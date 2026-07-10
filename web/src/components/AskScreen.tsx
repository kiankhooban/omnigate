import { useId, useState, type FormEvent } from 'react'
import DatasetPicker from './DatasetPicker'
import ExampleCard, { type CardTint } from './ExampleCard'
import GlowField from './GlowField'
import PointCloud from './PointCloud'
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
 * The Ask screen: OmniGate's front door, IWC redesign. A deep-navy statement
 * panel (the two-tone focal) carries the big Fraunces caps headline over a
 * live point cloud of REAL papalexi cells rendered in glowing light points;
 * the command input, dataset picker, CTA, and frosted example cards sit on
 * the powder ground below (the two-tone reverse). Submitting calls the
 * useOmni store's run(), which opens the SSE stream to the Result screen.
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
    <div className="relative mx-auto flex w-full max-w-4xl flex-col items-center gap-10 px-6 py-14">
      {/* HERO: deep-navy statement panel (IWC two-tone focal). The real-cell
          point cloud glows in light points against the navy; a navy glow
          field sits behind it; the big Fraunces caps headline sits on top.
          The literal headline text stays lowercase (display-caps uppercases
          it in CSS) so accessible name / tests read unchanged. */}
      <div
        className="animate-headline relative w-full overflow-hidden rounded-[28px] px-6 py-20 text-center sm:px-12 sm:py-28"
        style={{
          background:
            'linear-gradient(155deg, oklch(0.31 0.12 265) 0%, oklch(0.24 0.11 262) 55%, oklch(0.19 0.09 260) 100%)',
          boxShadow: '0 44px 110px -44px oklch(0.18 0.1 265 / 0.65)',
        }}
      >
        <GlowField variant="navy" />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0"
          style={{
            maskImage: 'radial-gradient(ellipse 90% 88% at 50% 46%, black 56%, transparent 100%)',
            WebkitMaskImage: 'radial-gradient(ellipse 90% 88% at 50% 46%, black 56%, transparent 100%)',
          }}
        >
          <PointCloud tone="light" className="h-full w-full" />
        </div>

        <div className="relative z-10 mx-auto flex max-w-3xl flex-col items-center gap-5">
          <p
            className="font-sans text-[11px] uppercase tracking-[0.24em]"
            style={{ color: 'oklch(0.8 0.06 245)' }}
          >
            <span style={{ color: 'oklch(0.74 0.14 235)' }}>01</span>
            <span className="mx-2 opacity-50">/</span>
            OmniGate · ask your data
          </p>
          <h1
            className="display-caps font-display text-[clamp(3rem,8vw,5.75rem)] font-medium leading-[0.94]"
            style={{ color: 'oklch(0.96 0.02 250)' }}
          >
            what do you want to know?
          </h1>
          <p className="font-marker text-2xl leading-none" style={{ color: 'oklch(0.82 0.07 245)' }}>
            ask your real data anything
          </p>
        </div>
      </div>

      {/* Command area on the powder ground (the two-tone reverse). */}
      <form
        className="animate-enter flex w-full max-w-2xl flex-col items-center gap-6"
        style={{ animationDelay: '160ms' }}
        onSubmit={handleSubmit}
      >
        <label htmlFor={inputId} className="sr-only">
          Your question about the data
        </label>
        <div className="flex w-full items-center gap-3 rounded-2xl border border-hairline bg-surface px-5 py-4 shadow-[0_18px_50px_-30px_oklch(0.27_0.12_265_/_0.5)] transition-colors duration-150 ease-out focus-within:border-ink">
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
          className="mt-2 inline-flex items-center gap-2 rounded-full bg-cta px-7 py-3.5 font-sans text-sm font-medium text-bg transition-transform duration-150 ease-out active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring focus-visible:ring-offset-2 focus-visible:ring-offset-bg disabled:cursor-not-allowed disabled:opacity-40"
        >
          Run analysis
          <ArrowIcon className="h-4 w-4" />
        </button>
      </form>

      {/* Example queries: a tidy grid of frosted cards on the powder ground. */}
      <div className="grid w-full max-w-3xl grid-cols-1 gap-4 sm:grid-cols-2">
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
