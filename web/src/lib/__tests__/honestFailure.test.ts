import { describe, expect, it } from 'vitest'
import { honestFailureReason, isHonestFailure } from '../honestFailure'

describe('isHonestFailure', () => {
  it('detects the engine convention: an "error" key present', () => {
    expect(
      isHonestFailure({ error: 'no dose metadata', note: 'cannot compute requested score' }),
    ).toBe(true)
  })

  it('is false for an ordinary result with no error key, even if it has a "note" field (the engine also uses "note" on successful results)', () => {
    expect(isHonestFailure({ note: 'clustered', n_clusters: 5 })).toBe(false)
  })

  it('is false for a normal numeric result', () => {
    expect(isHonestFailure({ mean: 1.5, n_cells: 320 })).toBe(false)
  })

  it('is false when there is no result yet', () => {
    expect(isHonestFailure(null)).toBe(false)
  })

  it('catches a differently-worded refusal via the fallback scan (no "error" key, but a value reads as a refusal)', () => {
    expect(isHonestFailure({ reason: 'unable to compute this comparison' })).toBe(true)
  })

  it('catches a refusal signaled by the KEY name rather than the value', () => {
    expect(isHonestFailure({ cannot_answer: true })).toBe(true)
  })
})

describe('honestFailureReason', () => {
  it('prefers "note" over "error" when both are present (the engine writes the fuller explanation there)', () => {
    expect(
      honestFailureReason({ error: 'no dose metadata', note: 'cannot compute requested score' }),
    ).toBe('cannot compute requested score')
  })

  it('falls back to "error" when there is no note', () => {
    expect(honestFailureReason({ error: 'no dose metadata' })).toBe('no dose metadata')
  })

  it('falls back to the first non-empty string value when neither note nor error exist', () => {
    expect(honestFailureReason({ reason: 'unable to compute this comparison' })).toBe(
      'unable to compute this comparison',
    )
  })

  it('has a generic last-resort fallback when no string value exists at all', () => {
    expect(honestFailureReason({ n_obs: 0 })).toMatch(/cannot answer/i)
  })
})
