import { useEffect, useState } from 'react'
import { fetchDatasets, type Dataset } from '../lib/api'

type Status = 'loading' | 'error' | 'ready'

interface DatasetPickerProps {
  value: string | null
  onChange: (id: string) => void
}

const DEFAULT_DATASET_ID = 'papalexi'

/**
 * Quiet segmented control for picking the active dataset. Fetches
 * /api/datasets on mount; defaults the selection to papalexi once loaded.
 * Built on native radio inputs so arrow-key navigation between segments
 * and focus handling come for free from the browser.
 */
function DatasetPicker({ value, onChange }: DatasetPickerProps) {
  const [status, setStatus] = useState<Status>('loading')
  const [datasets, setDatasets] = useState<Dataset[]>([])
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    const controller = new AbortController()
    setStatus('loading')

    fetchDatasets(controller.signal)
      .then((data) => {
        setDatasets(data)
        setStatus('ready')
        const fallback = data.find((d) => d.id === DEFAULT_DATASET_ID) ?? data[0]
        if (fallback) onChange(fallback.id)
      })
      .catch((err: unknown) => {
        if (err instanceof DOMException && err.name === 'AbortError') return
        setStatus('error')
      })

    return () => controller.abort()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [attempt])

  if (status === 'loading') {
    return (
      <div
        role="status"
        aria-live="polite"
        className="inline-flex items-center gap-1 rounded-full border border-hairline bg-surface-2 p-1"
      >
        <span className="sr-only">Loading datasets…</span>
        {[0, 1, 2].map((i) => (
          <span
            key={i}
            aria-hidden="true"
            className="h-8 w-32 animate-pulse rounded-full bg-hairline opacity-50"
          />
        ))}
      </div>
    )
  }

  if (status === 'error') {
    return (
      <div className="flex items-center gap-3 text-sm text-muted">
        <span>Couldn&apos;t load datasets. Is the backend running?</span>
        <button
          type="button"
          onClick={() => setAttempt((n) => n + 1)}
          className="rounded-full border border-hairline px-3 py-1 text-xs uppercase tracking-[0.06em] text-faint transition-colors duration-150 hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring"
        >
          Retry
        </button>
      </div>
    )
  }

  // The currently-selected dataset, so we can show its real description + size
  // below the picker -- users otherwise can't tell which screen fits their
  // question. Uses the backend's own description (never invented copy).
  const activeDataset = datasets.find((d) => d.id === value)

  return (
    <div className="flex w-full flex-col items-start gap-2">
      <p className="font-sans text-[11px] uppercase tracking-[0.18em] on-navy-faint">Dataset</p>
      <div
        role="radiogroup"
        aria-label="Dataset"
        className="frost grid w-full grid-cols-3 gap-1 rounded-2xl p-1"
      >
        {datasets.map((d) => {
          const selected = d.id === value
          return (
            <label
              key={d.id}
              title={d.description}
              className={`relative flex cursor-pointer flex-col items-center justify-center gap-1 rounded-xl px-3 py-3 text-center transition-colors duration-150 ease-out ${
                selected
                  ? 'bg-surface text-ink-strong shadow-[0_6px_18px_-10px_oklch(0.2_0.1_265_/_0.5)]'
                  : 'text-muted hover:text-ink'
              }`}
            >
              <input
                type="radio"
                name="dataset"
                value={d.id}
                checked={selected}
                onChange={() => onChange(d.id)}
                className="peer absolute inset-0 h-full w-full cursor-pointer opacity-0"
              />
              <span className="font-sans text-[13px] font-medium leading-tight">{d.label}</span>
              {/* sr-only separator so screen readers don't run the label and
                  cell type together ("PapalexiTHP-1 monocytes"). */}
              <span className="sr-only">, </span>
              <span className="font-sans text-[10px] uppercase tracking-[0.08em] text-faint">
                {d.cell_type}
              </span>
              <span className="pointer-events-none absolute inset-0 rounded-xl ring-focus-ring ring-offset-1 ring-offset-transparent peer-focus-visible:ring-2" />
            </label>
          )
        })}
      </div>

      {/* What the selected dataset actually is, so users pick the right one. */}
      {activeDataset && (
        <p aria-live="polite" className="max-w-2xl font-sans text-[12px] leading-relaxed on-navy-faint">
          {activeDataset.description}{' '}
          <span className="on-navy-muted">
            {activeDataset.n_cells.toLocaleString()} cells · {activeDataset.n_genes.toLocaleString()} genes.
          </span>
        </p>
      )}
    </div>
  )
}

export default DatasetPicker
