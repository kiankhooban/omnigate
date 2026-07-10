import { useEffect, useRef } from 'react'
import { useReducedMotion } from './useReducedMotion'

/**
 * Scroll-reveal hook (IWC redesign). Attach the returned ref to an element
 * that already carries the `reveal` class (see index.css): when it scrolls
 * into view, an IntersectionObserver adds `is-visible`, which fires the
 * one-shot `rise-in` animation. Observed once, then unobserved.
 *
 * Under prefers-reduced-motion the element is marked visible immediately
 * (the CSS reduced-motion block also forces `.reveal { opacity: 1 }`, so
 * this is belt-and-suspenders for the JS path).
 */
export function useReveal<T extends HTMLElement = HTMLElement>() {
  const ref = useRef<T | null>(null)
  const reduced = useReducedMotion()

  useEffect(() => {
    const el = ref.current
    if (!el) return
    if (reduced || typeof IntersectionObserver === 'undefined') {
      el.classList.add('is-visible')
      return
    }
    const io = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            entry.target.classList.add('is-visible')
            io.unobserve(entry.target)
          }
        }
      },
      { threshold: 0.12, rootMargin: '0px 0px -8% 0px' },
    )
    io.observe(el)
    return () => io.disconnect()
  }, [reduced])

  return ref
}
