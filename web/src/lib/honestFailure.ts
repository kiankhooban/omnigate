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
 * Detected generically off the shape of `result`, not a single hardcoded
 * key: the primary, reliable signal is an `error` key (the engine's own
 * convention -- see engine.py's `_has_score_shift`, which uses exactly this
 * check to decide a result is NOT a claim worth falsifying). A fallback scan
 * catches a differently-worded refusal (a key or string value that reads as
 * "cannot"/"unable to answer") without assuming the engine only ever spells
 * it "error". A bare `note` field is NOT itself a failure signal on its own
 * -- the engine also uses `note` on ordinary successful results (e.g.
 * {"note": "clustered", "n_clusters": 5}), so presence of `note` alone must
 * not trip this.
 */
export function isHonestFailure(result: Record<string, unknown> | null): boolean {
  if (!result) return false
  if ('error' in result) return true

  const REFUSAL_RE = /\b(cannot|can't|unanswerable|unable to (compute|answer))\b/i
  return Object.entries(result).some(([key, value]) => {
    // Normalize snake_case keys ("cannot_answer") to spaces first: `_` is a
    // \w character, so `\bcannot\b` would otherwise fail to match across an
    // underscore boundary.
    if (REFUSAL_RE.test(key.replace(/_/g, ' '))) return true
    return typeof value === 'string' && REFUSAL_RE.test(value)
  })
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
