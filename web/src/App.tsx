import AskScreen from './components/AskScreen'
import ResultScreen from './components/ResultScreen'
import { useOmni } from './state/useOmni'

/**
 * Task 14: wires the Ask screen to the Result screen. Routes on
 * `store.datasetId` (non-null once a run has started, cleared back to null
 * only by `reset()`), NOT on `store.phase`: `run()` (useOmni.ts) resets
 * `phase` back to 'idle' as part of `{...initialData(), datasetId,
 * question}` and only the FIRST SSE event (e.g. code_delta) flips it away
 * from 'idle' again, so routing on `phase !== 'idle'` would leave the
 * screen showing the Ask form for the round-trip until that first event
 * lands -- `datasetId` is set synchronously inside `run()` itself, so it is
 * the field that is actually true the instant the user submits. There is no
 * separate router/URL: `run()` (called from AskScreen's submit) and
 * `reset()` (called from ResultScreen's "new question" button) are the only
 * two transitions. ResultScreen still gates its own body on `phase ===
 * 'idle'` (Task 12/13, unchanged), so for that brief pre-first-event window
 * the Result screen is mounted but intentionally renders nothing yet --
 * that is a sub-second gap in practice (the code-gen call's first token),
 * not a blank dead end, and it still correctly gets the Ask form off screen
 * immediately so it cannot be resubmitted mid-flight.
 *
 * The Ask screen's centered/text-center layout is intentionally NOT reused
 * for the Result screen: ResultScreen is a left-aligned editorial workspace
 * that manages its own width/padding, so `main` drops `items-center
 * justify-center text-center` and the tiny "OmniGate" label (ResultScreen
 * repeats that label itself in its own header) once a run has started.
 */
function App() {
  const datasetId = useOmni((s) => s.datasetId)
  const showResult = datasetId !== null

  return (
    <div className="relative min-h-[100dvh] overflow-hidden bg-bg">
      {/* Soft radial glow blob: one blob, low opacity, heavily blurred, behind content. */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute left-1/2 top-[-20%] h-[720px] w-[1100px] -translate-x-1/2 rounded-full opacity-[0.15] blur-[120px]"
        style={{
          background:
            'radial-gradient(circle, var(--accent-blue) 0%, transparent 70%)',
        }}
      />

      {/* Film grain: single fixed full-screen overlay, subtle texture only. */}
      <div
        aria-hidden="true"
        className="grain-overlay pointer-events-none fixed inset-0 z-50 opacity-[0.04]"
      />

      {showResult ? (
        <main className="relative z-10 flex min-h-[100dvh] flex-col">
          <ResultScreen />
        </main>
      ) : (
        <main className="relative z-10 mx-auto flex min-h-[100dvh] max-w-content flex-col items-center justify-center px-6 text-center">
          {/* Tiny tracked sans label vs. the marker-font hero below -- the
              "font contradiction" DESIGN.md calls for. */}
          <p className="mb-2 font-sans text-xs uppercase tracking-[0.06em] text-faint">
            OmniGate
          </p>
          <AskScreen />
        </main>
      )}
    </div>
  )
}

export default App
