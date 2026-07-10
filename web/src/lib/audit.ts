/**
 * Typed fetch helper for GET /api/audit (Task C5, the self-audit trust
 * centerpiece).
 *
 * Mirrors lib/predict.ts's style: uses API_BASE, throws AuditHttpError on
 * non-ok so a 503 (server/audit_api.py's honest "artifact not precomputed"
 * failure) is distinguishable from a generic network error, never a blank
 * panel.
 *
 * The `Audit` type matches predict_core.leave_one_out's REAL return shape
 * exactly (server/predict_core.py) -- claude_neighbors is always present
 * here because GET /api/audit always calls leave_one_out with the
 * precomputed choices (unlike predict.py's own key-free startup audit,
 * which omits it).
 */

import { API_BASE } from './api'

export interface AuditPerPerturbation {
  id: string
  domain: string
  jaccard: number
  directional: number
}

export interface AuditArmMean {
  jaccard: number
  directional: number
}

export interface AuditDomainBreakdown {
  jaccard: number | null
  directional: number | null
}

export interface AuditArm {
  per_perturbation: AuditPerPerturbation[]
  mean: AuditArmMean
  within_domain: AuditDomainBreakdown
  cross_domain: AuditDomainBreakdown
}

export interface ArmDifferenceMetric {
  mean_diff: number
  ci_low: number
  ci_high: number
}

export interface ArmDifferenceCI {
  pair: string
  directional: ArmDifferenceMetric
  jaccard: ArmDifferenceMetric
}

export interface Audit {
  n: number
  random_neighbors: AuditArm
  claude_neighbors: AuditArm
  cosine_neighbors: AuditArm
  shuffle_baseline: AuditArm
  arm_difference_ci: ArmDifferenceCI
}

/** Thrown for a non-ok /api/audit response; `status` lets callers tell a
 * 503 (honest "self-audit not precomputed" failure) apart from any other
 * non-2xx without re-parsing the message string. */
export class AuditHttpError extends Error {
  status: number

  constructor(status: number, statusText: string) {
    super(`GET /api/audit failed: ${status} ${statusText}`)
    this.name = 'AuditHttpError'
    this.status = status
  }
}

export async function fetchAudit(signal?: AbortSignal): Promise<Audit> {
  const res = await fetch(`${API_BASE}/api/audit`, { signal })
  if (!res.ok) {
    throw new AuditHttpError(res.status, res.statusText)
  }
  return (await res.json()) as Audit
}
