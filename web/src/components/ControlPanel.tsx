import type { ControlState } from '../state/useOmni'
import StatsReadout from './StatsReadout'

interface ControlPanelProps {
  control: ControlState
}

/**
 * The negative-control panel (Task 13): the label-permutation falsification
 * beat from the Task 7 `control_*` events (`store.control`). Presented as a
 * sub-section attached to the analysis -- a quieter card sitting after
 * StatsReadout/Interpretation, labeled "Negative control" rather than a
 * second top-level result -- not a separate result.
 *
 * USER AMENDMENT (2026-07-08, binding): the control `result` dict is
 * rendered GENERICALLY, by reusing StatsReadout verbatim rather than
 * hardcoding `observed`/`null_mean`/`null_sd`/`empirical_p`/`n_perm` as
 * fixed fields. The event contract's shape is unchanged; this component
 * just never assumes it.
 *
 * Three states, all driven off `store.control` (no separate loading state:
 * Task 7's contract only ever lands one of these two outcomes once the
 * `controlling` phase resolves):
 *   - success: `control.result` is set -> the null-histogram figure (if any)
 *     + the generic stats readout + a plain-English falsification framing.
 *   - `control.failedReason` is set -> the honest failure sentence, with NO
 *     numbers rendered (nothing to fabricate a readout from).
 *   - neither is set (no control ran, e.g. the analysis had no score shift
 *     to test) -> renders nothing. Absent gracefully.
 */
function ControlPanel({ control }: ControlPanelProps) {
  const hasFailure = control.failedReason !== undefined
  const hasResult = control.result !== undefined

  if (!hasFailure && !hasResult) return null

  return (
    <section
      aria-label="Negative control"
      className="rounded-2xl border border-hairline bg-surface p-6"
    >
      <p className="font-sans text-xs uppercase tracking-[0.06em] text-faint">Negative control</p>

      {hasFailure ? (
        <p className="mt-2 font-sans text-sm text-ink-strong">
          negative control could not be computed: {control.failedReason}
        </p>
      ) : (
        <>
          <p className="mt-2 font-sans text-sm text-muted">
            we tried to destroy this result by shuffling the labels ~200 times; if the effect
            survived random reshuffling, it is probably real and not a fluke of this particular
            grouping.
          </p>

          {control.figureB64 && (
            <img
              src={`data:image/png;base64,${control.figureB64}`}
              alt="Null distribution histogram from the label-permutation negative control, with the observed statistic marked."
              className="mt-4 w-full rounded-lg border border-hairline"
            />
          )}

          {control.result && (
            <div className="mt-4">
              <StatsReadout result={control.result} label="Negative control stats" />
            </div>
          )}
        </>
      )}
    </section>
  )
}

export default ControlPanel
