import type { ReactNode } from 'react'

/**
 * The IWC numbered section label: a tiny tracked sans caption prefixed by a
 * two-digit index in the lighter accent blue (e.g. "01 / MECHANISM"). This
 * is the "font contradiction" partner to the Fraunces display headline: the
 * whisper-small grotesque against the large editorial serif.
 */
function SectionLabel({ index, children }: { index?: string; children: ReactNode }) {
  return (
    <p className="font-sans text-[11px] uppercase tracking-[0.14em] text-faint">
      {index && <span className="text-accent-blue">{index}</span>}
      {index && <span className="mx-1.5 text-hairline">/</span>}
      {children}
    </p>
  )
}

export default SectionLabel
