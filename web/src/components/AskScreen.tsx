import { useId, useRef, useState, type DragEvent, type FormEvent } from 'react'
import DatasetPicker from './DatasetPicker'
import ExampleCard, { type CardTint } from './ExampleCard'
import { useOmni } from '../state/useOmni'
import { useRotatingPlaceholder } from '../lib/useRotatingPlaceholder'

// Placeholder phrasings the empty command box cycles through, so a first-time
// visitor sees the SHAPE of a question instead of a blank field. Index 0 stays
// the original single-example string (deterministic first paint).
const PLACEHOLDER_QUESTIONS = [
  'which knockout kills the interferon response?',
  'cluster the cells and find the odd population',
  'which genes separate STAT2 knockout from control?',
  'show the top marker genes per cluster',
]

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
  const inputRef = useRef<HTMLInputElement>(null)
  const run = useOmni((s) => s.run)

  const canRun = query.trim().length > 0 && datasetId !== null
  const placeholder = useRotatingPlaceholder(PLACEHOLDER_QUESTIONS, query.trim().length === 0)
  // Drag-and-drop: an example card can be dragged onto the command box. This is
  // additive -- tapping a card still fills it -- so it never becomes the only
  // (undiscoverable) way in. dragOver drives the drop-target glow.
  const [dragOver, setDragOver] = useState(false)

  function handleDrop(e: DragEvent<HTMLDivElement>) {
    e.preventDefault()
    const dropped = e.dataTransfer.getData('text/plain')
    if (dropped) {
      setQuery(dropped)
      inputRef.current?.focus()
    }
    setDragOver(false)
  }

  function handleSubmit(e: FormEvent) {
    e.preventDefault()
    if (!canRun || !datasetId) return
    run(datasetId, query.trim())
  }

  // Clicking an example fills the box AND focuses it, so the user sees where
  // their words land and can edit or hit enter -- a silent fill left people
  // unsure anything happened.
  function handleExample(question: string) {
    setQuery(question)
    inputRef.current?.focus()
  }

  // "Surprise me": pick a random example and run it immediately -- the
  // lowest-friction path to a first real result for someone who has no idea
  // what to type. Falls back to fill+focus if the dataset is still loading.
  function handleSurprise() {
    const pick = EXAMPLE_QUESTIONS[Math.floor(Math.random() * EXAMPLE_QUESTIONS.length)]
    setQuery(pick.question)
    if (datasetId) run(datasetId, pick.question)
    else inputRef.current?.focus()
  }

  return (
    <div className="relative flex w-full max-w-content flex-col items-start gap-9">
      {/* Hero: light ITC Garamond caps on the aurora, left-aligned on a strong
          editorial axis (IWC pushes headlines off dead-center, leaving open
          negative space to the right). The literal text stays lowercase
          (display-caps uppercases it in CSS) so the accessible name / tests
          read "what do you want to know?" unchanged. */}
      <div className="animate-headline flex max-w-4xl flex-col items-start gap-4 text-left">
        <h1 className="display-caps on-navy font-display text-[clamp(3rem,8.5vw,6rem)] font-medium leading-[0.92]">
          what do you want to know?
        </h1>
        <p className="font-marker text-2xl leading-none on-navy-muted">ask your real data anything</p>
        {/* Plain-English "what is this": closes the gap for a first-time
            visitor. Set in the Caveat marker font to match the note above. */}
        <p className="max-w-xl font-marker text-xl leading-snug on-navy-muted">
          Ask a question about a real single-cell dataset in plain English. OmniGate writes and runs
          the analysis for you, then shows the figure, the numbers, and the exact code it ran.
        </p>
      </div>

      {/* Two columns: the command area on the left, the example queries in the
          previously-empty space to its right. Collapses to a single stacked
          column below lg. */}
      <div className="flex w-full flex-col gap-8 xl:flex-row xl:items-start xl:gap-14">
        {/* Command area: light/frosted panels floating on the aurora. */}
        <form
          className="animate-enter flex w-full max-w-2xl flex-col items-start gap-6 xl:shrink-0"
          style={{ animationDelay: '160ms' }}
          onSubmit={handleSubmit}
        >
          <label htmlFor={inputId} className="sr-only">
            Your question about the data
          </label>
          {/* Doubles as a drop target for example cards (see handleDrop); the
              glow appears while a card is dragged over it. */}
          <div
            onDragOver={(e) => {
              e.preventDefault()
              if (!dragOver) setDragOver(true)
            }}
            onDragLeave={() => setDragOver(false)}
            onDrop={handleDrop}
            className={`frost flex w-full items-center gap-3 rounded-2xl px-5 py-4 transition-[border-color,box-shadow] duration-150 ease-out focus-within:border-ink ${
              dragOver ? 'border-ink ring-2 ring-[color:oklch(0.8_0.1_240)]' : ''
            }`}
          >
            <MagnifierIcon className="h-5 w-5 shrink-0 text-accent-blue" />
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

          <DatasetPicker value={datasetId} onChange={setDatasetId} />

          <div className="mt-2 flex flex-wrap items-center gap-3">
            <button
              type="submit"
              disabled={!canRun}
              className="inline-flex items-center gap-2 rounded-full bg-bg px-7 py-3.5 font-sans text-sm font-semibold text-ink-strong shadow-[0_18px_44px_-20px_oklch(0.1_0.05_260_/_0.8)] transition-transform duration-150 ease-out hover:-translate-y-0.5 active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:oklch(0.8_0.1_240)] disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:translate-y-0"
            >
              Run analysis
              <ArrowIcon className="h-4 w-4" />
            </button>
            {/* Zero-friction first result for the "I don't know what to type"
                visitor: fills a real question and runs it. */}
            <button
              type="button"
              onClick={handleSurprise}
              className="inline-flex items-center gap-2 rounded-full border border-[color:oklch(0.8_0.06_260_/_0.5)] px-5 py-3.5 font-sans text-sm font-medium on-navy transition-colors duration-150 ease-out hover:border-[color:oklch(0.85_0.06_260)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring active:scale-[0.97]"
            >
              Surprise me
            </button>
          </div>
        </form>

        {/* Example queries, now beside the command area. Drag one onto the box,
            or tap it (both call the same fill). */}
        <aside className="animate-enter flex w-full max-w-2xl flex-col gap-3 xl:-mt-8 xl:max-w-none xl:flex-1" style={{ animationDelay: '220ms' }}>
          <p className="font-sans text-[11px] uppercase tracking-[0.18em] on-navy-faint">
            Drag or tap an example
          </p>
          <div className="grid w-full grid-cols-1 gap-4 sm:grid-cols-2">
            {EXAMPLE_QUESTIONS.map((ex, i) => (
              <ExampleCard
                key={ex.id}
                tint={ex.tint}
                label={ex.label}
                question={ex.question}
                onSelect={handleExample}
                className="animate-card-enter w-full"
                style={{ animationDelay: `${240 + i * 60}ms` }}
              />
            ))}
          </div>
        </aside>
      </div>
    </div>
  )
}

export default AskScreen
