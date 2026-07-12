import { useEffect, useState } from 'react'

/**
 * Cycles a text input's placeholder through a list of example phrasings so an
 * empty box demonstrates what belongs in it (the blank-box-paralysis fix on
 * the front door). Rotation only runs while `enabled` is true (i.e. the input
 * is empty); once the user types, the caller passes enabled=false and the
 * placeholder is irrelevant anyway. Index 0 is returned on first render, so
 * the initial paint is deterministic (stable for tests/SSR). No matchMedia:
 * swapping placeholder text is not vestibular motion, and avoiding it keeps
 * this safe to render in jsdom without a mock.
 */
export function useRotatingPlaceholder(
  phrases: string[],
  enabled = true,
  intervalMs = 3200,
): string {
  const [index, setIndex] = useState(0)

  useEffect(() => {
    if (!enabled || phrases.length <= 1) return
    const id = setInterval(() => {
      setIndex((n) => (n + 1) % phrases.length)
    }, intervalMs)
    return () => clearInterval(id)
  }, [enabled, phrases.length, intervalMs])

  return phrases[index] ?? phrases[0] ?? ''
}
