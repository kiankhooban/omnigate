import { useMemo } from 'react'
import type { DeGene } from '../lib/predict'

// Diverging DE bar chart, lifted + restyled from cell-sandbox's
// DeGeneList.tsx (Task C4 brief): up to this many genes per side, ranked
// by score and paired row-for-row around a shared center axis.
const MAX_PER_SIDE = 6

// Token remap (Task C4, critical): cell-sandbox uses baseline/perturbed
// tokens that do not exist in OmniGate. baseline (down) -> cool,
// perturbed (up) -> warm, per DESIGN.md's data-signal pair (cool =
// down/baseline, warm = up/changed; warm allowed here only as a data
// signal).
function formatScore(g: DeGene): string {
  return g.direction === 'up' ? `▲ +${Math.abs(g.score).toFixed(2)}` : `▼ -${Math.abs(g.score).toFixed(2)}`
}

interface Row {
  down?: DeGene
  up?: DeGene
}

interface DeGeneChartProps {
  genes: DeGene[]
  /** Always predicted styling in OmniGate (there is no verified/measured
   * chart in this schema) -- default true, kept as a prop for parity with
   * the lifted component's shape. */
  predicted?: boolean
}

function DeGeneChart({ genes, predicted = true }: DeGeneChartProps) {
  const { rows, maxScore } = useMemo(() => {
    const ups = genes
      .filter((g) => g.direction === 'up')
      .sort((a, b) => Math.abs(b.score) - Math.abs(a.score))
      .slice(0, MAX_PER_SIDE)
    const downs = genes
      .filter((g) => g.direction === 'down')
      .sort((a, b) => Math.abs(b.score) - Math.abs(a.score))
      .slice(0, MAX_PER_SIDE)
    // Single scale across all DE genes (not just the shown rows), and
    // Math.abs() guards a signed score from ever producing a negative-
    // width bar -- both the honesty-scale and the abs-guard the brief
    // calls out explicitly.
    const maxScore = Math.max(1e-6, ...genes.map((g) => Math.abs(g.score)))
    const count = Math.max(ups.length, downs.length)
    const rows: Row[] = []
    for (let i = 0; i < count; i++) rows.push({ down: downs[i], up: ups[i] })
    return { rows, maxScore }
  }, [genes])

  if (rows.length === 0) {
    return <p className="font-sans text-[13px] text-muted">No differential expression data.</p>
  }

  return (
    <div>
      <div className="mb-3.5 flex items-center gap-1.5">
        <h3 className="font-sans text-[11px] uppercase tracking-[0.06em] text-faint">
          Differential expression
        </h3>
        {predicted && (
          <span className="rounded-full border border-dashed border-hairline px-1.5 py-0.5 font-sans text-[10px] leading-none text-faint">
            predicted
          </span>
        )}
      </div>
      <div className="flex flex-col gap-1.5">
        {rows.map((row, i) => (
          <div
            key={row.up?.gene ?? row.down?.gene ?? i}
            className="grid items-center gap-1"
            // 80px name columns (was 56px): 56px clipped 8-char HGNC symbols,
            // collapsing distinct genes into identical-looking labels (e.g.
            // HLA-DPA1 and HLA-DPB1 both showed as "HLA-DP..."). 80px fits
            // typical symbols; truncate + title stays as fallback for rarer
            // long ones.
            style={{ gridTemplateColumns: '80px 44px 1fr 2px 1fr 44px 80px' }}
          >
            <span
              className="truncate text-right font-mono text-[12px] text-muted"
              title={row.down?.gene}
            >
              {row.down?.gene ?? ''}
            </span>
            <span className="text-right font-mono text-[11px] tabular-nums text-cool">
              {row.down ? formatScore(row.down) : ''}
            </span>
            <div className="relative h-3.5">
              {row.down && (
                <div
                  className="absolute right-0 top-0 h-full rounded-l-sm bg-cool transition-[width] duration-200 ease-out"
                  style={{
                    width: `${(Math.abs(row.down.score) / maxScore) * 100}%`,
                    transitionDelay: `${i * 45}ms`,
                  }}
                />
              )}
            </div>
            {/* Center axis: dashed hairline for predicted (the only case in
                OmniGate -- there is no verified/measured chart here). */}
            <div className={predicted ? 'h-3.5 border-l border-dashed border-hairline' : 'h-3.5 bg-hairline'} />
            <div className="relative h-3.5">
              {row.up && (
                <div
                  className="absolute left-0 top-0 h-full rounded-r-sm bg-warm transition-[width] duration-200 ease-out"
                  style={{
                    width: `${(Math.abs(row.up.score) / maxScore) * 100}%`,
                    transitionDelay: `${i * 45}ms`,
                  }}
                />
              )}
            </div>
            <span className="text-left font-mono text-[11px] tabular-nums text-warm">
              {row.up ? formatScore(row.up) : ''}
            </span>
            <span
              className="truncate text-left font-mono text-[12px] text-muted"
              title={row.up?.gene}
            >
              {row.up?.gene ?? ''}
            </span>
          </div>
        ))}
      </div>
      <div className="mt-2.5 flex justify-between font-sans text-[10px] uppercase tracking-[0.06em] text-faint">
        <span>▼ down</span>
        <span>up ▲</span>
      </div>
    </div>
  )
}

export default DeGeneChart
