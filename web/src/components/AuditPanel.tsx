import { useEffect } from 'react'
import { useAudit } from '../state/useAudit'
import type { Audit, AuditArm } from '../lib/audit'

/**
 * The self-audit panel (Task C5): the trust centerpiece. Renders the
 * leave-one-out audit fetched once from GET /api/audit -- every number
 * below is read straight off the `audit` store state, formatted only
 * (`.toFixed`/rounding), never computed or invented client-side (THE MOAT,
 * see AuditPanel.test.tsx's "moat check").
 *
 * Mounted at the bottom of PredictScreen.tsx (C4 CARRY: the audit backs
 * "why trust this prediction"). Fetch-once via useAudit().load(), which is
 * idempotent, so mounting this alongside repeated predictions never
 * refetches.
 */

function pct(value: number): string {
  return `${Math.round(value * 100)}%`
}

function mono(value: number): string {
  return value.toFixed(2)
}

function AuditLoading() {
  return (
    <section aria-label="Self-audit" className="rounded-2xl border border-hairline bg-surface-2 p-6">
      <p className="font-sans text-xs uppercase tracking-[0.06em] text-faint">Self-audit</p>
      <p className="mt-3 flex items-center gap-2 font-mono text-[13px] text-faint">
        <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-cool animate-pulse" />
        loading the leave-one-out self-audit...
      </p>
    </section>
  )
}

function AuditErrorPanel({ message }: { message: string }) {
  return (
    <section aria-label="Self-audit" className="rounded-2xl border border-hairline bg-surface p-6">
      <p className="font-sans text-xs uppercase tracking-[0.06em] text-faint">Self-audit</p>
      <p className="mt-2 font-sans text-sm leading-relaxed text-muted">{message}</p>
    </section>
  )
}

/** One arm's compact readout: a fill bar (proportional to directional
 * recovery) plus the raw jaccard/directional numbers in mono. */
function ArmBar({
  label,
  note,
  arm,
  barClassName,
}: {
  label: string
  note?: string
  arm: AuditArm
  barClassName: string
}) {
  const width = Math.max(2, Math.round(arm.mean.directional * 100))
  return (
    <div className="flex flex-col gap-1">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
        <span className="font-sans text-[12px] font-medium on-navy">{label}</span>
        <span className="font-mono text-[11px] tabular-nums on-navy-muted">
          directional {mono(arm.mean.directional)} · jaccard {mono(arm.mean.jaccard)}
        </span>
      </div>
      {note && <p className="font-sans text-[11px] on-navy-faint">{note}</p>}
      <div className="h-2 w-full overflow-hidden rounded-full bg-[oklch(0.5_0.06_265_/_0.4)]">
        <div className={`h-full rounded-full ${barClassName}`} style={{ width: `${width}%` }} />
      </div>
    </div>
  )
}

function DomainBreakdownRow({ label, arm }: { label: string; arm: AuditArm }) {
  const within = arm.within_domain.directional
  const cross = arm.cross_domain.directional
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-0.5 font-mono text-[11px] on-navy-muted">
      <span className="font-sans text-[11px] uppercase tracking-[0.06em] on-navy-faint">{label}</span>
      <span>within-domain {within === null ? 'n/a' : mono(within)}</span>
      <span>cross-domain {cross === null ? 'n/a' : mono(cross)}</span>
    </div>
  )
}

/** Compact per-perturbation distribution for the deployed (claude_neighbors)
 * arm: one small bar per held-out perturbation, directional score. */
function PerPerturbationStrip({ arm }: { arm: AuditArm }) {
  return (
    <div className="flex flex-wrap items-end gap-1.5">
      {arm.per_perturbation.map((r) => (
        <div key={r.id} className="flex flex-col items-center gap-1" title={`${r.id} (${r.domain})`}>
          <div
            className="w-2 rounded-t-sm bg-warm"
            style={{ height: `${Math.max(2, Math.round(r.directional * 32))}px` }}
          />
          <span className="font-mono text-[9px] on-navy-faint">{mono(r.directional)}</span>
        </div>
      ))}
    </div>
  )
}

function AuditContent({ audit }: { audit: Audit }) {
  const claudePct = pct(audit.claude_neighbors.mean.directional)
  const randomPct = pct(audit.random_neighbors.mean.directional)
  const diff = audit.arm_difference_ci.directional

  // The trust centerpiece is the workspace's one navy statement band -- the
  // two-tone reverse that ties the powder workspace back to the front door's
  // navy aurora. Inner dividers/text switch to light-on-dark roles.
  const divider = 'border-b border-[oklch(0.66_0.09_262_/_0.24)]'

  return (
    <section aria-label="Self-audit" className="panel-navy animate-enter overflow-hidden">
      <div className={`${divider} px-6 pt-7 pb-5`}>
        <p className="font-sans text-[11px] uppercase tracking-[0.14em] accent-on-navy">Self-audit</p>
        <h2 className="mt-2 text-balance font-display text-2xl leading-snug on-navy sm:text-[26px]">
          Claude-picked neighbors recover {claudePct} of top differential-expression genes on{' '}
          {audit.n} held-out real perturbations, vs {randomPct} by random selection.
        </h2>
        <p className="mt-3 font-mono text-[12px] tabular-nums on-navy-muted">
          arm difference (claude − random), directional: {mono(diff.mean_diff)} [{mono(diff.ci_low)}, {mono(diff.ci_high)}]
        </p>
        <p className="mt-2 font-sans text-[12px] leading-relaxed on-navy-faint">
          This measures the method overall, not your specific query: the same
          leave-one-out score across all {audit.n} atlas perturbations, so it does
          not change per prediction.
        </p>
      </div>

      <div className={`flex flex-col gap-4 ${divider} px-6 py-5`}>
        <ArmBar label="deployed pipeline" arm={audit.claude_neighbors} barClassName="bg-warm" />
        <ArmBar label="floor" arm={audit.random_neighbors} barClassName="bg-[oklch(0.72_0.12_248)]" />
        <ArmBar
          label="oracle ceiling"
          note="oracle ceiling: sees the held-out answer, not achievable at prediction time"
          arm={audit.cosine_neighbors}
          barClassName="border border-dashed border-[oklch(0.75_0.08_260_/_0.6)] bg-transparent"
        />
      </div>

      <div className={`flex flex-col gap-1.5 ${divider} px-6 py-4`}>
        <h3 className="mb-1 font-sans text-[11px] uppercase tracking-[0.06em] on-navy-faint">
          Within-domain vs cross-domain
        </h3>
        <DomainBreakdownRow label="deployed" arm={audit.claude_neighbors} />
        <DomainBreakdownRow label="floor" arm={audit.random_neighbors} />
        <DomainBreakdownRow label="oracle" arm={audit.cosine_neighbors} />
      </div>

      <div className={`${divider} px-6 py-4`}>
        <h3 className="mb-2 font-sans text-[11px] uppercase tracking-[0.06em] on-navy-faint">
          Per-perturbation (deployed pipeline)
        </h3>
        <PerPerturbationStrip arm={audit.claude_neighbors} />
      </div>

      <p className="px-6 py-3.5 font-sans text-[11px] leading-relaxed on-navy-faint">
        Honest caveats: papalexi and sciplex2 are different datasets blended into one atlas; the
        atlas is small (n = {audit.n}); this method extends to the full scPerturb corpus but is
        deliberately not scaled here.
      </p>
    </section>
  )
}

function AuditPanel() {
  const status = useAudit((s) => s.status)
  const audit = useAudit((s) => s.audit)
  const error = useAudit((s) => s.error)
  const load = useAudit((s) => s.load)

  useEffect(() => {
    load()
  }, [load])

  if (status === 'error') {
    return <AuditErrorPanel message={error ?? 'Self-audit not available.'} />
  }
  if (status === 'done' && audit) {
    return <AuditContent audit={audit} />
  }
  return <AuditLoading />
}

export default AuditPanel
