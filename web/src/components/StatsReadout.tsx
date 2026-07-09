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
  // Small-but-nonzero floats must NOT collapse to "0": Scanpy DE adjusted
  // p-values and permutation empirical_p (this app's core computed outputs,
  // and exactly what the negative-control panel shows) are routinely far
  // below 1e-4. Rendering them as "0" would silently falsify a real
  // computed number, which is the opposite of the compute-not-generate
  // honesty this readout exists to prove. So anything nonzero below 1e-4
  // gets scientific notation; exact zero stays "0"; normal-magnitude
  // floats round to 4 decimals with trailing zeros dropped.
  const abs = Math.abs(n)
  if (abs > 0 && abs < 1e-4) return n.toExponential(2)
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

  // DESIGN.md: highlight the headline NUMBER. The result schema is generic
  // (no key is special-cased), so "headline" is positional: the first entry
  // whose value is an actual finite number gets promoted to the large slot.
  // If no entry is numeric (e.g. a DE result that is a bare gene list),
  // there is no giant headline at all -- everything falls into the plain
  // key/value list rather than blowing up a stringified array in the
  // headline slot.
  const headlineIndex = entries.findIndex(
    ([, value]) => typeof value === 'number' && Number.isFinite(value),
  )
  const headline = headlineIndex >= 0 ? entries[headlineIndex] : null
  const rest = headline === null ? entries : entries.filter((_, i) => i !== headlineIndex)

  return (
    <section
      aria-label={label}
      className="rounded-2xl border border-hairline bg-surface-2 p-6"
    >
      {headline && (
        <>
          <p className="font-sans text-xs uppercase tracking-[0.06em] text-faint">
            {formatKey(headline[0])}
          </p>
          <p className="mt-1 font-mono text-3xl text-ink-strong">{formatValue(headline[1])}</p>
        </>
      )}

      {rest.length > 0 && (
        <dl
          className={`divide-y divide-hairline border-t border-hairline font-mono text-sm ${
            headline ? 'mt-5' : ''
          }`}
        >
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
