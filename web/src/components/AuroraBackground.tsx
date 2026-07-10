import { useEffect, useRef } from 'react'

/**
 * The soft luminous aurora that IWC's hero uses: a deep navy gradient ground
 * (.bg-aurora-base) with large, heavily-blurred blooms, plus an INTERACTIVE
 * highlight bloom that follows the cursor. The pinkish/whitish light in the
 * reference is exactly this: a bright periwinkle-white glow tracking the
 * pointer over the navy, revealing the lighter gradient wherever the cursor
 * goes. Ambient blooms drift on long staggered loops so the field still moves
 * when the pointer is idle.
 *
 * Pointer position is written to CSS custom properties (--mx/--my) via a
 * requestAnimationFrame lerp for a smooth trailing follow, so tracking never
 * triggers React re-renders. Reduced-motion parks the highlight near the
 * headline and skips both the drift and the tracking.
 */
function AuroraBackground({ className = '' }: { className?: string }) {
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const el = ref.current
    if (!el) return

    // Start the highlight up-and-left, over the headline's editorial axis.
    let targetX = window.innerWidth * 0.32
    let targetY = window.innerHeight * 0.4
    let curX = targetX
    let curY = targetY
    el.style.setProperty('--mx', `${curX}px`)
    el.style.setProperty('--my', `${curY}px`)

    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    if (reduce) return // static field, no cursor tracking

    let raf = 0
    const onMove = (e: PointerEvent) => {
      targetX = e.clientX
      targetY = e.clientY
    }
    const tick = () => {
      // Lerp toward the pointer for a soft, liquid trailing motion.
      curX += (targetX - curX) * 0.075
      curY += (targetY - curY) * 0.075
      el.style.setProperty('--mx', `${curX}px`)
      el.style.setProperty('--my', `${curY}px`)
      raf = requestAnimationFrame(tick)
    }
    window.addEventListener('pointermove', onMove, { passive: true })
    raf = requestAnimationFrame(tick)
    return () => {
      window.removeEventListener('pointermove', onMove)
      cancelAnimationFrame(raf)
    }
  }, [])

  return (
    <div ref={ref} aria-hidden="true" className={`pointer-events-none absolute inset-0 overflow-hidden ${className}`}>
      {/* Ambient drifting blooms: deep, navy-leaning so the ground stays navy
          and the moving highlight supplies the bright light. */}
      <div
        className="aurora-a absolute -left-[15%] -top-[22%] h-[85%] w-[72%] rounded-full blur-[90px]"
        style={{ background: 'radial-gradient(circle, oklch(0.5 0.1 288) 0%, transparent 64%)', opacity: 0.55 }}
      />
      <div
        className="aurora-b absolute -right-[12%] top-[2%] h-[78%] w-[66%] rounded-full blur-[100px]"
        style={{ background: 'radial-gradient(circle, oklch(0.42 0.12 302) 0%, transparent 64%)', opacity: 0.5 }}
      />
      <div
        className="aurora-c absolute bottom-[-28%] left-[8%] h-[85%] w-[82%] rounded-full blur-[110px]"
        style={{ background: 'radial-gradient(circle, oklch(0.36 0.1 260) 0%, transparent 64%)', opacity: 0.55 }}
      />
      <div
        className="aurora-a absolute bottom-[-14%] right-[12%] h-[58%] w-[52%] rounded-full blur-[90px]"
        style={{
          background: 'radial-gradient(circle, oklch(0.44 0.11 246) 0%, transparent 64%)',
          opacity: 0.45,
          animationDelay: '-13s',
        }}
      />

      {/* Interactive highlight: bright periwinkle-white glow that follows the
          cursor (the reference's pinkish/whitish light). Centered on the
          pointer via a translate off the --mx/--my custom properties. */}
      <div
        className="absolute left-0 top-0 h-[820px] w-[820px] rounded-full blur-[100px] will-change-transform"
        style={{
          background:
            'radial-gradient(circle, oklch(0.9 0.045 318 / 0.5) 0%, oklch(0.78 0.09 292 / 0.34) 32%, oklch(0.6 0.11 280 / 0.14) 55%, transparent 72%)',
          transform: 'translate(calc(var(--mx, 50vw) - 50%), calc(var(--my, 40vh) - 50%))',
        }}
      />
    </div>
  )
}

export default AuroraBackground
