import DeGeneChart from './DeGeneChart'
import type { Prediction } from '../lib/predict'

// Matches TruthPanel.tsx's TYPE_BADGE vocabulary (Task C4 brief).
const TYPE_BADGE: Record<Prediction['type'], string> = {
  gene_ko: 'knockout',
  drug: 'drug',
}

interface PredictionCardProps {
  prediction: Prediction
}

/**
 * The prediction result card (Task C4), lifted + restyled from
 * cell-sandbox's TruthPanel.tsx and adapted to OmniGate's `Prediction`
 * schema (brief section "The exact backend contract"). Simplifications
 * vs TruthPanel: `status` is always 'predicted' here (OmniGate has no
 * verified/unknown state), so there is no branching on status -- every
 * card is the PREDICTED case -- and `worth_testing.verdict` is free text,
 * rendered directly rather than mapped through a yes/maybe/no lookup.
 *
 * THE MOAT: every number below (`de_genes` scores, `analogs[].similarity`
 * / `analog_similarity`, `confidence.score`, `audit` figures) is read
 * straight off the `prediction` prop, formatted only (`.toFixed`), never
 * computed or invented client-side. See
 * PredictionCard.test.tsx's "moat check" for the traced-to-prop assertion.
 */
function PredictionCard({ prediction }: PredictionCardProps) {
  const {
    query,
    targets,
    type,
    confidence,
    de_genes,
    analogs,
    mechanism,
    novelty,
    worth_testing,
    provenance,
    audit,
    analog_similarity,
  } = prediction

  const title = targets.length > 0 ? targets.join(', ') : query
  const headerLine = targets.length > 0 ? targets.join(', ') : TYPE_BADGE[type]

  return (
    <div className="animate-enter overflow-hidden rounded-2xl border border-hairline bg-surface">
      {/* 1. Header: label line, headline, type/PREDICTED/confidence chips. */}
      <div className="border-b border-hairline px-6 pt-7 pb-5">
        <p className="font-sans text-[11px] uppercase tracking-[0.06em] text-faint">{headerLine}</p>
        <h2 className="mt-1.5 break-words text-balance font-display text-2xl leading-[1.15] tracking-[-0.02em] text-ink-strong sm:text-[26px]">
          {title}
        </h2>
        <div className="mt-3 flex flex-wrap items-center gap-1.5">
          <span className="rounded-full border border-hairline px-2 py-0.5 font-sans text-[11px] uppercase tracking-[0.06em] text-muted">
            {TYPE_BADGE[type]}
          </span>
          <span className="rounded-full border border-dashed border-hairline px-2 py-0.5 font-sans text-[11px] uppercase tracking-[0.06em] text-ink">
            Predicted
          </span>
          <span className="rounded-full border border-hairline bg-surface-2 px-2 py-0.5 font-sans text-[11px] uppercase tracking-[0.06em] text-muted">
            {confidence.level} confidence
          </span>
        </div>
        {/* confidence.reason lives here (not just inside the mechanism block
            below) so the honest low-confidence/no-analog case -- which has
            no mechanism prose at all -- still surfaces WHY confidence is
            low, per the brief's "low chip + reason" honest state. */}
        <p className="mt-2 font-sans text-[11px] text-faint">{confidence.reason}</p>
      </div>

      {/* 2. Worth-testing headline (free text verdict, per the brief). */}
      {worth_testing.verdict !== '' && (
        <div className="border-b border-hairline px-6 py-5">
          <p className="font-sans text-[16px] font-semibold leading-snug text-ink-strong">
            {worth_testing.verdict}
          </p>
          <p className="mt-1 font-sans text-[13px] text-muted">{worth_testing.reason}</p>
        </div>
      )}

      {/* 3. Diverging DE chart, always predicted styling here. */}
      {de_genes.length > 0 && (
        <div className="border-b border-hairline px-6 py-5">
          <DeGeneChart genes={de_genes} predicted />
        </div>
      )}

      {/* 4. Mechanism + confidence reason. */}
      {mechanism !== '' && (
        <div className="border-b border-hairline px-6 py-5">
          <h3 className="mb-2 font-sans text-[11px] uppercase tracking-[0.06em] text-faint">Mechanism</h3>
          <p className="max-w-[60ch] font-sans text-[13px] leading-relaxed text-muted">{mechanism}</p>
        </div>
      )}

      {/* 5. Novelty. */}
      {novelty !== '' && (
        <div className="border-b border-hairline px-6 py-5">
          <h3 className="mb-2 font-sans text-[11px] uppercase tracking-[0.06em] text-faint">Novelty</h3>
          <p className="max-w-[60ch] font-sans text-[13px] leading-relaxed text-muted">{novelty}</p>
        </div>
      )}

      {/* 6. Analogs reasoned from. similarity prefers analog_similarity[id]
          (the map the brief calls the source of truth), falling back to
          the analog's own `similarity` field. */}
      <div className="border-b border-hairline px-6 py-5">
        <h3 className="mb-1 font-sans text-[11px] uppercase tracking-[0.06em] text-faint">Reasoned from</h3>
        {analogs.length > 0 ? (
          <>
            <p className="mb-2.5 font-sans text-[11px] text-faint">
              Each value is the analog's similarity to the blended prediction
              (not the analogs' agreement with each other, which drives confidence above).
            </p>
            <div className="flex flex-wrap gap-1.5">
            {analogs.map((a) => {
              const similarity = analog_similarity[a.id] ?? a.similarity
              return (
                <span
                  key={a.id}
                  title={a.reason}
                  className="rounded-full border border-hairline bg-surface-2 px-2.5 py-1 font-sans text-[11px] text-muted"
                >
                  {a.label} <span className="font-mono text-faint">{similarity.toFixed(2)}</span>
                </span>
              )
            })}
            </div>
          </>
        ) : (
          <p className="font-sans text-[12px] text-faint">No close measured analog.</p>
        )}
      </div>

      {/* 7. Audit context: compact random-vs-cosine strip. cosine is
          explicitly labeled "oracle ceiling" (not performance) -- the
          headline claude-vs-random claim is C5's panel, not this one. */}
      <div className="border-b border-hairline px-6 py-4">
        <h3 className="mb-1 font-sans text-[11px] uppercase tracking-[0.06em] text-faint">
          Reference audit on this domain: {audit.domain} (n={audit.n})
        </h3>
        <p className="mb-2 font-sans text-[11px] text-faint">
          Leave-one-out over the {audit.n} held-out '{audit.domain}' perturbations only.
          The deployed Claude-vs-random result across all perturbations is the self-audit below.
        </p>
        <div className="flex flex-wrap gap-x-6 gap-y-1 font-mono text-[11px] text-muted">
          <span>random neighbors: jaccard {audit.random_neighbors_mean.jaccard.toFixed(2)}, directional {audit.random_neighbors_mean.directional.toFixed(2)}</span>
          <span>cosine neighbors (oracle ceiling): jaccard {audit.cosine_neighbors_mean.jaccard.toFixed(2)}, directional {audit.cosine_neighbors_mean.directional.toFixed(2)}</span>
        </div>
      </div>

      {/* 8. Provenance, pinned at the bottom. */}
      <div className="px-6 py-3.5 font-mono text-[10px] text-faint">{provenance}</div>
    </div>
  )
}

export default PredictionCard
