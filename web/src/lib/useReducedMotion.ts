import { useEffect, useState } from 'react'

const QUERY = '(prefers-reduced-motion: reduce)'

/**
 * Tracks `prefers-reduced-motion` at the JS level (not just CSS). Most of
 * the vault's calm-motion rule is already handled globally by the
 * `@media (prefers-reduced-motion: reduce)` block in index.css (it
 * collapses every CSS animation/transition duration to ~0), but the
 * signature code-typing motion (Task 12) needs a JS-level flag too: the
 * blinking cursor is conditionally rendered, not just animated, so under
 * reduced motion it never mounts at all rather than mounting and
 * instantly-not-visibly blinking.
 */
export function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState(() =>
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia(QUERY).matches
      : false,
  )

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return
    const mql = window.matchMedia(QUERY)
    const handler = (e: MediaQueryListEvent) => setReduced(e.matches)
    mql.addEventListener('change', handler)
    return () => mql.removeEventListener('change', handler)
  }, [])

  return reduced
}
