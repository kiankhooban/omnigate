import { useId, useState } from 'react'
import DatasetPicker from './DatasetPicker'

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

/**
 * The Ask screen: OmniGate's front door. Static for Task 9 -- the hero
 * question, command input, dataset picker, and CTA are all wired up, but
 * submitting does not call /api/analyze yet (that lands in Task 11).
 */
function AskScreen() {
  const [query, setQuery] = useState('')
  const [datasetId, setDatasetId] = useState<string | null>(null)
  const inputId = useId()

  const canRun = query.trim().length > 0

  return (
    <div className="flex w-full flex-col items-center gap-10 px-6 py-20 text-center">
      <h1 className="max-w-2xl animate-enter text-balance font-marker text-[clamp(2.75rem,7vw,4.5rem)] leading-[1.05] text-ink-strong">
        what do you want to know?
      </h1>

      <form
        className="flex w-full max-w-2xl flex-col items-center gap-6 animate-enter"
        style={{ animationDelay: '80ms' }}
        onSubmit={(e) => e.preventDefault()}
      >
        <label htmlFor={inputId} className="sr-only">
          Your question about the data
        </label>
        <div className="flex w-full items-center gap-3 rounded-2xl border border-hairline bg-surface px-5 py-4 transition-colors duration-150 ease-out focus-within:border-ink">
          <MagnifierIcon className="h-5 w-5 shrink-0 text-faint" />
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
  )
}

export default AskScreen
