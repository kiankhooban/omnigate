/**
 * Soft radial glow blobs (IWC "Texture & depth"). One to three large, very
 * soft, low-opacity blue blobs bleeding from the edges, heavily blurred,
 * pointer-events-none, always behind content. On powder grounds they read
 * blue; the `navy` variant is for deep-navy statement bands, where the glow
 * is a lighter powder/cyan so it reads against the dark.
 *
 * Blobs drift very slowly (animate-blob). Reduced-motion collapses the drift
 * to static via the global media query in index.css.
 */

type GlowFieldProps = {
  variant?: 'powder' | 'navy'
  className?: string
}

const POWDER_BLOBS = [
  {
    className: 'left-1/2 top-[-24%] h-[760px] w-[1120px] -translate-x-1/2 opacity-[0.16]',
    color: 'var(--accent-blue)',
    delay: '0s',
  },
  {
    className: '-left-[12%] top-[38%] h-[520px] w-[520px] opacity-[0.12]',
    color: 'var(--cool)',
    delay: '-6s',
  },
  {
    className: '-right-[10%] bottom-[-14%] h-[600px] w-[640px] opacity-[0.1]',
    color: 'var(--accent-blue)',
    delay: '-11s',
  },
]

const NAVY_BLOBS = [
  {
    className: 'left-1/2 top-[-20%] h-[560px] w-[900px] -translate-x-1/2 opacity-[0.24]',
    color: 'var(--accent-blue)',
    delay: '0s',
  },
  {
    className: '-right-[8%] bottom-[-20%] h-[520px] w-[560px] opacity-[0.18]',
    color: 'oklch(0.72 0.11 230)',
    delay: '-8s',
  },
]

function GlowField({ variant = 'powder', className = '' }: GlowFieldProps) {
  const blobs = variant === 'navy' ? NAVY_BLOBS : POWDER_BLOBS
  return (
    <div aria-hidden="true" className={`pointer-events-none absolute inset-0 overflow-hidden ${className}`}>
      {blobs.map((b, i) => (
        <div
          key={i}
          className={`animate-blob absolute rounded-full blur-[120px] ${b.className}`}
          style={{
            background: `radial-gradient(circle, ${b.color} 0%, transparent 70%)`,
            animationDelay: b.delay,
          }}
        />
      ))}
    </div>
  )
}

export default GlowField
