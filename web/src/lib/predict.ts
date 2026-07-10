/**
 * Typed fetch helper for POST /api/predict (Task C4).
 *
 * Mirrors api.ts's `fetchDatasets` style (uses `API_BASE`, throws on
 * non-ok with status text). A missing backend API key surfaces as a 503
 * (server/predict.py, honest-failure discipline) -- `PredictHttpError`
 * carries the status so callers/UI can distinguish that case from a
 * generic network failure and show the "backend has no API key" message
 * instead of a blanket error.
 */

import { API_BASE } from './api'
import type { ArmDifferenceCI } from './audit'

export interface Confidence {
  level: 'high' | 'medium' | 'low'
  score: number
  reason: string
}

export interface DeGene {
  gene: string
  direction: 'up' | 'down'
  score: number
}

export interface Analog {
  id: string
  label: string
  domain: string
  reason: string
  similarity: number
}

export interface WorthTesting {
  verdict: string
  reason: string
}

export interface AuditArm {
  jaccard: number
  directional: number
}

export interface AuditContext {
  domain: string
  n: number
  random_neighbors_mean: AuditArm
  cosine_neighbors_mean: AuditArm
  // The backend's /api/predict audit strip forwards leave_one_out's full
  // arm_difference_ci verbatim (the nested {pair, directional, jaccard}
  // shape), same type the /api/audit panel uses. This field is not rendered
  // on the prediction card today; the type is kept accurate so a future
  // render reads real fields, not `undefined`.
  arm_difference_ci: ArmDifferenceCI
}

export interface Prediction {
  status: 'predicted'
  query: string
  targets: string[]
  type: 'gene_ko' | 'drug'
  confidence: Confidence
  de_genes: DeGene[]
  analogs: Analog[]
  mechanism: string
  novelty: string
  worth_testing: WorthTesting
  provenance: string
  audit: AuditContext
  analog_similarity: Record<string, number>
}

/** Thrown for a non-ok /api/predict response; `status` lets callers tell a
 * 503 (honest "no API key configured" failure) apart from any other
 * non-2xx without re-parsing the message string. */
export class PredictHttpError extends Error {
  status: number

  constructor(status: number, statusText: string) {
    super(`POST /api/predict failed: ${status} ${statusText}`)
    this.name = 'PredictHttpError'
    this.status = status
  }
}

export async function postPredict(query: string, signal?: AbortSignal): Promise<Prediction> {
  const res = await fetch(`${API_BASE}/api/predict`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ query }),
    signal,
  })
  if (!res.ok) {
    throw new PredictHttpError(res.status, res.statusText)
  }
  return (await res.json()) as Prediction
}
