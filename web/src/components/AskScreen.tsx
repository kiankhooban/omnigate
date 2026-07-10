import { useId, useState, type FormEvent } from 'react'
import DatasetPicker from './DatasetPicker'
import ExampleCard, { type CardTint } from './ExampleCard'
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
  annotation?: string
  annotationClassName?: string
  positionClassName: string
}

/**
 * The 3-4 floating example-query cards (Task 10, Kinetic personality layer).
 * Every question is real and answerable against the default papalexi
 * (immune/CRISPR-perturbation) dataset. Positions are asymmetric around the
 * input on large screens (`lg:absolute`, anchored to the AskScreen root's
 * `relative` box via the parent's `lg:contents` wrapper) and fall back to a
 * simple stacked flex list on small screens. Only two cards carry a
 * handwritten annotation, keeping Caveat's second allowed use (see
 * DESIGN.md) to the 1-2-per-screen cap.
 */
const EXAMPLE_QUESTIONS: ExampleQuestion[] = [
  {
    id: 'interferon',
    tint: 'blue',
    label: 'PERTURBATION',
    question: 'Which knockout most reduces the interferon response?',
    annotation: '← try this',
    annotationClassName: '-top-6 right-2 -rotate-6',
    positionClassName: 'lg:absolute lg:-left-6 lg:top-0 lg:w-56 lg:-rotate-3',
  },
  {
    id: 'cluster',
    tint: 'peach',
    label: 'CLUSTERING',
    question: 'Cluster the cells and find the odd population.',
    // lg:-right-6 (not -8): the AskScreen root's containing block sits
    // inside App's `main` px-6 (24px) page padding, so an absolute offset
    // deeper than -6 (24px) pushes the card past the page's own padding
    // edge -- clipped ~8px by App's `overflow-hidden` wrapper in the
    // ~1024-1088px band, where the mx-auto margin around this max-w-5xl
    // root is ~0. -6 matches the page padding exactly, same as the
    // 'interferon'/'markers' cards below, so nothing overflows at 1024px+.
    positionClassName: 'lg:absolute lg:-right-6 lg:top-44 lg:w-52 lg:rotate-2',
  },
  {
    id: 'stat2',
    tint: 'green',
    label: 'DIFF EXPRESSION',
    question: 'Which genes separate STAT2 knockout from control?',
    positionClassName: 'lg:absolute lg:-left-6 lg:bottom-4 lg:w-56 lg:rotate-2',
  },
  {
    id: 'markers',
    tint: 'purple',
    label: 'MARKER GENES',
    question: 'Show the top marker genes per cluster.',
    annotation: 'your data, answered',
    annotationClassName: '-bottom-6 left-3 -rotate-3',
    positionClassName: 'lg:absolute lg:-right-6 lg:bottom-16 lg:w-52 lg:-rotate-2',
  },
]

/**
 * The Ask screen: OmniGate's front door. The hero question, command input,
 * dataset picker, and CTA were wired up in Task 9; Task 10 adds the
 * floating example cards -- clicking one lifts its question up into the
 * input via setQuery, since AskScreen owns that state. Task 11 wires
 * submit to the useOmni store's run() action, which opens the SSE stream;
 * the result screen that reads the store's phase/code/result/etc lands in
 * Tasks 12-13, so this is deliberately just the trigger, not a rendering.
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
    <div className="relative mx-auto flex w-full max-w-5xl flex-col items-center px-6 py-20 text-center">
      {/* The signature hero motif: a live point cloud of REAL papalexi cells
          (public/cells.json), sitting behind the hero text. The radial mask
          melts it into the powder ground and keeps the centre readable. The
          ambient glow blobs are provided globally by App's <GlowField />. */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 z-0 h-[60%]"
        style={{
          maskImage: 'radial-gradient(ellipse 72% 66% at 50% 40%, black 42%, transparent 100%)',
          WebkitMaskImage: 'radial-gradient(ellipse 72% 66% at 50% 40%, black 42%, transparent 100%)',
        }}
      >
        <PointCloud className="h-full w-full" />
      </div>

      {/* Optional dotted sine-wave connectors (DESIGN.md "Texture & depth"),
          echoing IWC -- quiet, hairline, --faint, decorative only.
          preserveAspectRatio="none" deliberately stretches the 100x100
          viewBox non-uniformly to fill this wide-short box, but a plain
          stroke-width is defined in the SAME user-space units as the path,
          so that non-uniform x/y scale also stretched the stroke itself,
          reading as an uneven hairline (thicker along one axis than the
          other). vector-effect="non-scaling-stroke" fixes exactly that: it
          renders the stroke at a constant screen-space width regardless of
          any (including non-uniform) scaling from the viewBox transform, so
          the dotted line reads as one even hairline weight end to end. */}
      <svg
        aria-hidden="true"
        viewBox="0 0 100 100"
        preserveAspectRatio="none"
        className="pointer-events-none absolute inset-0 hidden h-full w-full opacity-40 lg:block"
      >
        <path
          d="M 8 16 Q 25 6, 40 20 T 70 26 Q 85 30, 92 22"
          fill="none"
          stroke="var(--faint)"
          strokeWidth="1.5"
          vectorEffect="non-scaling-stroke"
          strokeDasharray="1.1 2.6"
          strokeLinecap="round"
        />
        <path
          d="M 10 84 Q 28 94, 45 80 T 90 74"
          fill="none"
          stroke="var(--faint)"
          strokeWidth="1.5"
          vectorEffect="non-scaling-stroke"
          strokeDasharray="1.1 2.6"
          strokeLinecap="round"
        />
      </svg>

      <div className="relative z-10 flex w-full max-w-2xl flex-col items-center gap-8">
        {/* IWC caps-serif hero. The literal text stays lowercase (CSS uppercases
            it via display-caps) so the accessible name and existing tests read
            "what do you want to know?" unchanged. */}
        <h1 className="display-caps animate-headline max-w-3xl text-balance font-display text-[clamp(2.6rem,6.6vw,4.8rem)] font-medium leading-[0.98] text-ink-strong">
          what do you want to know?
        </h1>

        {/* The single marker accent (Caveat), demoted from hero to a small
            handwritten note under it. */}
        <p
          className="animate-enter -mt-3 font-marker text-2xl leading-none text-muted"
          style={{ animationDelay: '120ms' }}
        >
          ask your real data anything
        </p>

        <form
          className="flex w-full max-w-2xl flex-col items-center gap-6 animate-enter"
          style={{ animationDelay: '160ms' }}
          onSubmit={handleSubmit}
        >
          <label htmlFor={inputId} className="sr-only">
            Your question about the data
          </label>
          <div className="frost flex w-full items-center gap-3 rounded-2xl px-5 py-4 transition-[border-color,box-shadow] duration-150 ease-out focus-within:border-ink">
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
            className="mt-4 inline-flex items-center gap-2 rounded-full bg-cta px-7 py-3.5 font-sans text-sm font-medium text-bg transition-transform duration-150 ease-out active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring focus-visible:ring-offset-2 focus-visible:ring-offset-bg disabled:cursor-not-allowed disabled:opacity-40"
          >
            Run analysis
            <ArrowIcon className="h-4 w-4" />
          </button>
        </form>
      </div>

      {/* Floating example cards: stacked flex list on small screens,
          asymmetric absolute positioning (relative to this root) on lg+.
          `lg:contents` drops this wrapper from the box tree at lg so each
          card's `lg:absolute` positions against the AskScreen root instead
          of this inner div. */}
      <div className="mt-12 flex w-full max-w-sm flex-col gap-4 lg:contents">
        {EXAMPLE_QUESTIONS.map((ex, i) => (
          <ExampleCard
            key={ex.id}
            tint={ex.tint}
            label={ex.label}
            question={ex.question}
            annotation={ex.annotation}
            annotationClassName={ex.annotationClassName}
            onSelect={setQuery}
            className={`animate-card-enter w-full ${ex.positionClassName}`}
            style={{ animationDelay: `${160 + i * 50}ms` }}
          />
        ))}
      </div>
    </div>
  )
}

export default AskScreen
