import { useEffect, useRef } from 'react'
import { useReducedMotion } from '../lib/useReducedMotion'

/**
 * The signature hero motif: a live point cloud of REAL single-cell data.
 * `public/cells.json` holds ~3500 genuine papalexi cells projected to 2D
 * (PC1/PC2 of log1p-normalized top-1000-HVG counts, extracted once from
 * papalexi_subset.h5ad). So the IWC particle-cloud aesthetic is literally
 * OmniGate's data, not decoration.
 *
 * Points drift with a slow per-point sinusoid and the whole cloud breathes
 * gently. Under prefers-reduced-motion it draws once and holds. The canvas
 * is pointer-events-none atmosphere behind the hero text; the edge mask
 * (set by the caller) melts it into the powder ground.
 */

type CellsFile = { points?: [number, number][] }

type Pt = {
  x: number
  y: number
  phase: number
  amp: number
  r: number
  a: number
  hi: boolean
}

// Point colours per ground. `light` (for deep-navy panels) is the hero case:
// bright powder/cyan cells that glow against the dark. `dark` is navy cells
// for the rare powder-ground use.
const TONE = {
  light: { base: '150,190,238', hi: '150,220,255' },
  dark: { base: '42,64,132', hi: '96,140,214' },
} as const

function PointCloud({
  className = '',
  tone = 'dark',
}: {
  className?: string
  tone?: keyof typeof TONE
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const reduced = useReducedMotion()

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return

    let raf = 0
    let mounted = true
    let pts: Pt[] = []
    let w = 0
    let h = 0
    let dpr = 1
    let minx = 0
    let maxx = 1
    let miny = 0
    let maxy = 1
    const col = TONE[tone]

    function resize() {
      const parent = canvas?.parentElement
      if (!parent || !canvas) return
      dpr = Math.min(window.devicePixelRatio || 1, 2)
      w = parent.clientWidth
      h = parent.clientHeight
      canvas.width = Math.floor(w * dpr)
      canvas.height = Math.floor(h * dpr)
      canvas.style.width = `${w}px`
      canvas.style.height = `${h}px`
    }

    function project(px: number, py: number): [number, number] {
      const pad = 0.1
      const nx = (px - minx) / (maxx - minx || 1)
      const ny = (py - miny) / (maxy - miny || 1)
      const x = (pad + nx * (1 - 2 * pad)) * w
      const y = (pad + (1 - ny) * (1 - 2 * pad)) * h
      return [x, y]
    }

    function draw(t: number) {
      if (!mounted || !ctx || !canvas) return
      ctx.clearRect(0, 0, canvas.width, canvas.height)
      ctx.save()
      ctx.scale(dpr, dpr)
      const breathe = reduced ? 1 : 1 + Math.sin(t / 6000) * 0.013
      const cx = w / 2
      const cy = h / 2
      for (const p of pts) {
        let [x, y] = project(p.x, p.y)
        if (!reduced) {
          const dt = t / 1000
          x += Math.cos(dt * 0.45 + p.phase) * p.amp
          y += Math.sin(dt * 0.45 + p.phase * 1.3) * p.amp
        }
        x = cx + (x - cx) * breathe
        y = cy + (y - cy) * breathe
        ctx.beginPath()
        ctx.arc(x, y, p.r, 0, Math.PI * 2)
        ctx.fillStyle = p.hi ? `rgba(${col.hi},${p.a})` : `rgba(${col.base},${p.a})`
        ctx.fill()
      }
      ctx.restore()
      if (!reduced) raf = requestAnimationFrame(draw)
    }

    fetch('/cells.json')
      .then((r) => r.json() as Promise<CellsFile>)
      .then((data) => {
        if (!mounted) return
        const points = data.points ?? []
        if (points.length === 0) return
        let a = Infinity
        let b = -Infinity
        let c = Infinity
        let d = -Infinity
        for (const [x, y] of points) {
          if (x < a) a = x
          if (x > b) b = x
          if (y < c) c = y
          if (y > d) d = y
        }
        minx = a
        maxx = b
        miny = c
        maxy = d
        pts = points.map(([x, y], i) => ({
          x,
          y,
          phase: (i * 0.618) % (Math.PI * 2),
          amp: reduced ? 0 : 0.7 + (i % 5) * 0.32,
          r: 1.0 + (((i * 7) % 10) / 10) * 1.4,
          a: 0.34 + (((i * 13) % 10) / 10) * 0.5,
          hi: i % 7 === 0,
        }))
        resize()
        cancelAnimationFrame(raf)
        raf = requestAnimationFrame(draw)
      })
      .catch(() => {
        /* graceful: no cloud if the file is unavailable */
      })

    function onResize() {
      resize()
      if (reduced && pts.length > 0) draw(0)
    }
    window.addEventListener('resize', onResize)
    return () => {
      mounted = false
      cancelAnimationFrame(raf)
      window.removeEventListener('resize', onResize)
    }
  }, [reduced, tone])

  return <canvas ref={canvasRef} aria-hidden="true" className={`pointer-events-none ${className}`} />
}

export default PointCloud
