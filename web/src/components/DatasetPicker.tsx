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

  return (
    <div
      role="radiogroup"
      aria-label="Dataset"
      className="inline-flex items-center gap-1 rounded-full border border-hairline bg-surface-2 p-1"
    >
      {datasets.map((d) => {
        const selected = d.id === value
        return (
          <label
            key={d.id}
            className={`group relative flex cursor-pointer flex-col items-start rounded-full px-4 py-1.5 transition-colors duration-150 ease-out ${
              selected ? 'bg-surface text-ink-strong' : 'text-muted hover:text-ink'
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
            <span className="text-sm leading-tight">{d.label}</span>
            {/* sr-only separator: visually the cell type sits on its own line
                (flex-col), but the accessible name is the label's flattened
                text content, so without a separator screen readers announce
                "PapalexiTHP-1 monocytes" run together. */}
            <span className="sr-only">, </span>
            <span className="font-sans text-[11px] uppercase tracking-[0.06em] text-faint">
              {d.cell_type}
            </span>
            <span className="pointer-events-none absolute inset-0 rounded-full ring-focus-ring ring-offset-2 ring-offset-bg peer-focus-visible:ring-2" />
          </label>
        )
      })}
    </div>
  )
}

export default DatasetPicker
