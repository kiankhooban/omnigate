/**
 * Detects the engine's "honest failure" result shape (docs/SPEC.md section
 * 7, server/engine.py's HONEST_FAILURE_RESPONSE / `_has_score_shift`'s
 * "error" check): the run still reaches `done` -- the generated code
 * executed without crashing and drew a labeled fallback figure -- but the
 * computed `result` dict itself states the question could not be answered,
 * e.g. {"error": "no dose metadata", "note": "cannot compute requested
 * score"}. This is content-level, not phase-level: `phase` stays 'done',
 * never 'failed' (a real post-retry execution failure is the separate case
 * ResultScreen/CodePanel already handle via phase === 'failed').
 *
 * Detected off a DEDICATED signal only, never off free-text prose: an
 * `error` key (the engine's own convention -- see engine.py's
 * `_has_score_shift`, which uses exactly this check to decide a result is
 * NOT a claim worth falsifying), or an explicit truthy boolean flag whose
 * key name reads as a cannot-compute marker (e.g. `cannot_compute`,
 * `unanswerable`). Deliberately generic on the flag's exact spelling (any
 * truthy-boolean key matching /cannot|unanswerable|unable/) rather than
 * hardcoding one brittle key, but this never scans `note` or any other
 * free-text VALUE: `result` fields are LLM-authored prose and the engine
 * uses `note` on ordinary successful results too (e.g. {"score": 0.42,
 * "note": "cannot fully rule out a batch effect in this subset"} is a real
 * success, not a failure) -- caveat wording inside a note must never flip
 * this.
 */
export function isHonestFailure(result: Record<string, unknown> | null): boolean {
  if (!result) return false
  // Non-empty check (not bare `'error' in result`): a key present with an
  // empty/falsy value is not a real failure signal to swap the readout on.
  if (result.error) return true

  const FLAG_KEY_RE = /cannot|unanswerable|unable/i
  return Object.entries(result).some(
    ([key, value]) => typeof value === 'boolean' && value === true && FLAG_KEY_RE.test(key),
  )
}

/**
 * Pulls the best human-readable reason out of an honest-failure result,
 * preferring `note` (the fuller explanation the engine writes) over `error`
 * (the short reason), then falling back to the first non-empty string value
 * present -- never assumes a single fixed key, matching `isHonestFailure`
 * above.
 */
export function honestFailureReason(result: Record<string, unknown>): string {
  const note = result.note
  if (typeof note === 'string' && note.trim()) return note
  const error = result.error
  if (typeof error === 'string' && error.trim()) return error
  const firstString = Object.values(result).find(
    (v): v is string => typeof v === 'string' && v.trim().length > 0,
  )
  return firstString ?? 'the available data cannot answer this question.'
}
