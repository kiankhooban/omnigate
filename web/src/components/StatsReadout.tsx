/**
 * Generic dict -> mono key/value renderer for the result view (Task 13).
 *
 * The `result` schema varies per question (the engine's `result` dict is
 * whatever the generated Scanpy code computed), so this never assumes fixed
 * keys. It iterates `Object.entries(result)` and renders every pair; the
 * FIRST entry is treated as the headline number (JS objects preserve
 * insertion order for string keys, and the engine always computes/serializes
 * its primary statistic first per docs/PLAN.md's `result` dict convention),
 * shown large above a compact key/value list for the rest.
 *
 * Reused verbatim (same component, not a re-implementation) by
 * ControlPanel.tsx for the negative-control's `result` dict, per the
 * 2026-07-08 amendment requiring that panel to also render generically.
 */

function formatNumber(n: number): string {
  if (!Number.isFinite(n)) return String(n)
  if (Number.isInteger(n)) return n.toLocaleString()
  // Round floats to 4 decimal places and drop trailing zeros (e.g.
  // 0.033333333 -> "0.0333", 1.5 -> "1.5").
  const rounded = Math.round(n * 10000) / 10000
  return String(rounded)
}

function formatValue(value: unknown): string {
  if (value === null || value === undefined) return 'n/a'
  if (typeof value === 'number') return formatNumber(value)
  if (typeof value === 'boolean') return value ? 'true' : 'false'
  if (Array.isArray(value)) {
    return value.length === 0 ? '[]' : `[${value.map(formatValue).join(', ')}]`
  }
  if (typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>)
    return entries.length === 0
      ? '{}'
      : `{${entries.map(([k, v]) => `${k}: ${formatValue(v)}`).join(', ')}}`
  }
  return String(value)
}

function formatKey(key: string): string {
  return key.replace(/_/g, ' ')
}

interface StatsReadoutProps {
  result: Record<string, unknown>
  /** Distinguishes the aria-label when this is reused for the negative
   * control's readout, so two "Computed stats" landmarks don't collide. */
  label?: string
}

function StatsReadout({ result, label = 'Computed stats' }: StatsReadoutProps) {
  const entries = Object.entries(result)
  if (entries.length === 0) return null

  const [headlineKey, headlineValue] = entries[0]
  const rest = entries.slice(1)

  return (
    <section
      aria-label={label}
      className="rounded-2xl border border-hairline bg-surface-2 p-6"
    >
      <p className="font-sans text-xs uppercase tracking-[0.06em] text-faint">
        {formatKey(headlineKey)}
      </p>
      <p className="mt-1 font-mono text-3xl text-ink-strong">{formatValue(headlineValue)}</p>

      {rest.length > 0 && (
        <dl className="mt-5 divide-y divide-hairline border-t border-hairline font-mono text-sm">
          {rest.map(([key, value]) => (
            <div key={key} className="flex items-baseline justify-between gap-4 py-2">
              <dt className="text-faint">{formatKey(key)}</dt>
              <dd className="text-ink">{formatValue(value)}</dd>
            </div>
          ))}
        </dl>
      )}
    </section>
  )
}

export default StatsReadout
