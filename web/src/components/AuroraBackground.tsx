/**
 * The soft luminous aurora that IWC's hero uses: large, heavily-blurred
 * periwinkle/lavender/soft-blue blooms drifting and scaling on long staggered
 * loops over the periwinkle base (.bg-aurora-base), merging into a smooth,
 * flowing gradient mesh. Pointer-events-none, behind content. Reduced-motion
 * (index.css global rule) freezes the drift into a static field.
 *
 * Replaces the earlier point-cloud hero, which read as hard noise rather than
 * the reference's soft light.
 */
function AuroraBackground({ className = '' }: { className?: string }) {
  return (
    <div aria-hidden="true" className={`pointer-events-none absolute inset-0 overflow-hidden ${className}`}>
      <div
        className="aurora-a absolute -left-[15%] -top-[22%] h-[85%] w-[72%] rounded-full blur-[90px]"
        style={{ background: 'radial-gradient(circle, oklch(0.76 0.085 285) 0%, transparent 64%)', opacity: 0.8 }}
      />
      <div
        className="aurora-b absolute -right-[12%] top-[2%] h-[78%] w-[66%] rounded-full blur-[100px]"
        style={{ background: 'radial-gradient(circle, oklch(0.6 0.12 302) 0%, transparent 64%)', opacity: 0.62 }}
      />
      <div
        className="aurora-c absolute bottom-[-28%] left-[8%] h-[85%] w-[82%] rounded-full blur-[110px]"
        style={{ background: 'radial-gradient(circle, oklch(0.54 0.11 258) 0%, transparent 64%)', opacity: 0.58 }}
      />
      <div
        className="aurora-a absolute bottom-[-14%] right-[12%] h-[58%] w-[52%] rounded-full blur-[90px]"
        style={{
          background: 'radial-gradient(circle, oklch(0.7 0.1 245) 0%, transparent 64%)',
          opacity: 0.5,
          animationDelay: '-13s',
        }}
      />
    </div>
  )
}

export default AuroraBackground
