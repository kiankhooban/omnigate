import { useState } from 'react'
import { flushSync } from 'react-dom'
import AskScreen from './components/AskScreen'
import AuroraBackground from './components/AuroraBackground'
import GlowField from './components/GlowField'
import PredictInput from './components/PredictInput'
import PredictScreen from './components/PredictScreen'
import ResultScreen from './components/ResultScreen'
import { useOmni } from './state/useOmni'
import { usePredict } from './state/usePredict'

type FrontDoorMode = 'analyze' | 'predict'

/**
 * The front door's mode toggle (Task C4): a quiet segmented control,
 * matching DatasetPicker's "quiet segmented control" treatment
 * (`rounded-full border-hairline bg-surface-2 p-1`, native radio inputs
 * so arrow-key segment navigation is free). Local to FrontDoor -- per the
 * brief, mode is local useState, not global store state; a redesign will
 * revisit this.
 */
function ModeToggle({ mode, onChange }: { mode: FrontDoorMode; onChange: (mode: FrontDoorMode) => void }) {
  const options: { id: FrontDoorMode; label: string }[] = [
    { id: 'analyze', label: 'Analyze' },
    { id: 'predict', label: 'Predict' },
  ]
  return (
    <div
      role="radiogroup"
      aria-label="Mode"
      className="frost inline-flex items-center gap-1 rounded-full p-1"
    >
      {options.map((opt) => {
        const selected = opt.id === mode
        return (
          <label
            key={opt.id}
            className={`relative flex cursor-pointer items-center rounded-full px-4 py-1.5 font-sans text-xs uppercase tracking-[0.06em] transition-colors duration-150 ease-out ${
              selected ? 'bg-surface text-ink-strong' : 'text-muted hover:text-ink'
            }`}
          >
            <input
              type="radio"
              name="front-door-mode"
              value={opt.id}
              checked={selected}
              onChange={() => onChange(opt.id)}
              className="peer absolute inset-0 h-full w-full cursor-pointer opacity-0"
            />
            <span>{opt.label}</span>
            <span className="pointer-events-none absolute inset-0 rounded-full ring-focus-ring ring-offset-2 ring-offset-bg peer-focus-visible:ring-2" />
          </label>
        )
      })}
    </div>
  )
}

/**
 * The front door (Task C4): the "OmniGate" label, the mode toggle, and
 * either the existing AskScreen (Analyze, untouched) or the new
 * PredictInput (Predict). Owns the mode as local state -- see ModeToggle's
 * comment on why this is not global store state.
 */
function FrontDoor() {
  const [mode, setMode] = useState<FrontDoorMode>('analyze')

  // Smooth crossfade between Analyze and Predict instead of a hard swap. The
  // View Transitions API snapshots the front-door content (view-transition-name
  // 'frontdoor', set below) before and after the mode change and tweens between
  // them; flushSync forces React's DOM update to happen inside the transition
  // callback. Browsers without the API (or with reduced-motion) fall back to an
  // instant swap.
  function selectMode(next: FrontDoorMode) {
    if (next === mode) return
    const doc = document as Document & {
      startViewTransition?: (cb: () => void) => void
    }
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    if (doc.startViewTransition && !reduce) {
      doc.startViewTransition(() => flushSync(() => setMode(next)))
    } else {
      setMode(next)
    }
  }

  return (
    <div className="bg-aurora-base relative min-h-[100dvh] w-full overflow-hidden">
      {/* Soft luminous aurora gradient mesh (IWC's hero), slowly drifting. */}
      <AuroraBackground />
      {/* Top bar: wordmark left, mode toggle right -- IWC frames its hero with a
          logo mark and a MENU control on the same top axis. */}
      <header className="absolute inset-x-0 top-0 z-20 mx-auto flex max-w-content items-center justify-between px-6 py-6 sm:px-10">
        <span className="font-display on-navy text-2xl leading-none tracking-[0.02em]">OmniGate</span>
        <ModeToggle mode={mode} onChange={selectMode} />
      </header>
      {/* Content is deliberately NOT centered: AskScreen/PredictInput are
          left-aligned (max-w-4xl, items-start) so the headline sits on a strong
          left editorial axis with open negative space to the right. The
          view-transition-name lets selectMode() crossfade this region on toggle. */}
      <div
        className="relative z-10 mx-auto flex min-h-[100dvh] max-w-content flex-col justify-center px-6 py-28 sm:px-10"
        style={{ viewTransitionName: 'frontdoor' }}
      >
        {mode === 'analyze' ? <AskScreen /> : <PredictInput />}
      </div>
    </div>
  )
}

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
 * two transitions. ResultScreen (Task 14 fix) renders a calm "connecting"
 * state for that brief pre-first-event window instead of nothing, since on
 * stage the code-gen call's time-to-first-token can run 1-3+ seconds and a
 * blank Result screen reads as broken; it still correctly gets the Ask form
 * off screen immediately so it cannot be resubmitted mid-flight.
 *
 * The Ask screen's centered/text-center layout is intentionally NOT reused
 * for the Result screen: ResultScreen is a left-aligned editorial workspace
 * that manages its own width/padding, so `main` drops `items-center
 * justify-center text-center` and the tiny "OmniGate" label (ResultScreen
 * repeats that label itself in its own header) once a run has started.
 *
 * Task C4 adds a third, independent screen: Predict. Routing is a strict
 * priority order, checked top to bottom -- `usePredict().status !== 'idle'`
 * wins first (a Predict run is active or just finished), then `datasetId
 * !== null` (an Analyze run is active, unchanged), else the front door.
 * usePredict is a SEPARATE store from useOmni (see usePredict.ts) so the
 * two flows cannot interfere with each other's state; the two `!== 'idle'`
 * / `!== null` checks are evaluated independently and never both true in
 * practice since submitting either flow only ever touches its own store.
 * PredictScreen reuses the same left-aligned workspace branch as
 * ResultScreen (both manage their own width/padding), while the front door
 * keeps the centered branch and now carries a quiet segmented mode toggle
 * (Analyze | Predict, default Analyze) -- see FrontDoor/ModeToggle above.
 */
function App() {
  const datasetId = useOmni((s) => s.datasetId)
  const predictStatus = usePredict((s) => s.status)
  const showPredict = predictStatus !== 'idle'
  const showResult = !showPredict && datasetId !== null

  return (
    <div className="relative min-h-[100dvh] overflow-hidden bg-bg">
      {/* Ambient IWC glow field: 2-3 soft blue blobs drifting behind every
          screen (powder variant). Replaces the old single static blob. */}
      <GlowField />

      {/* Film grain: single fixed full-screen overlay, subtle texture only. */}
      <div
        aria-hidden="true"
        className="grain-overlay pointer-events-none fixed inset-0 z-50 opacity-[0.04]"
      />

      {showPredict ? (
        <main className="relative z-10 flex min-h-[100dvh] flex-col">
          <PredictScreen />
        </main>
      ) : showResult ? (
        <main className="relative z-10 flex min-h-[100dvh] flex-col">
          <ResultScreen />
        </main>
      ) : (
        <main className="relative z-10">
          <FrontDoor />
        </main>
      )}
    </div>
  )
}

export default App
