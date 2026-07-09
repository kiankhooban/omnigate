import { useReducedMotion } from '../lib/useReducedMotion'

interface FigureViewProps {
  /** Raw base64 PNG bytes from the executor (no data: prefix). */
  figureB64: string
  /** Alt text: defaults to describing this as the computed figure per the
   * brief ("alt text describing it is the computed figure"), overridable
   * for the negative-control's null-histogram reuse. */
  alt?: string
  /** Filename offered by the download affordance. */
  filename?: string
}

/**
 * The figure slot in the result view (Task 13). Renders the executor's
 * actual PNG (compute-not-generate: this bitmap came from matplotlib in the
 * sandbox, nothing here draws or fabricates it) large, hairline-framed, with
 * a download affordance -- an `<a download>` pointing at the same data URI
 * used for `src`, so no extra JS/blob plumbing is needed to save the file.
 *
 * Reveal is a fade+rise (~220ms, within the DESIGN.md 200-300ms figure-
 * reveal window) via the shared `.animate-enter` keyframe, skipped under
 * prefers-reduced-motion (snap instead of tween) per the CodePanel
 * precedent (`lib/useReducedMotion.ts`).
 */
function FigureView({
  figureB64,
  alt = 'The computed figure from the analysis.',
  filename = 'omnigate-figure.png',
}: FigureViewProps) {
  const reducedMotion = useReducedMotion()
  const src = `data:image/png;base64,${figureB64}`

  return (
    <figure
      className={`overflow-hidden rounded-2xl border border-hairline bg-surface-2 p-4 ${
        reducedMotion ? '' : 'animate-enter'
      }`}
    >
      <img src={src} alt={alt} className="w-full rounded-lg" />
      <figcaption className="mt-4 flex items-center justify-end">
        <a
          href={src}
          download={filename}
          className="rounded-full border border-hairline px-3 py-1 font-sans text-xs uppercase tracking-[0.06em] text-faint transition-colors duration-150 ease-out hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring"
        >
          download
        </a>
      </figcaption>
    </figure>
  )
}

export default FigureView
