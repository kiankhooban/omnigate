import AskScreen from './components/AskScreen'

/**
 * Task 9: the static Ask screen -- OmniGate's front door. Builds on the
 * Task 8 base shell (tokens, offline fonts, grain + glow texture). Still
 * no routing or /api/analyze call; the hero, input, dataset picker, and
 * CTA are wired but submitting does nothing yet (Task 11).
 */
function App() {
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

      <main className="relative z-10 mx-auto flex min-h-[100dvh] max-w-content flex-col items-center justify-center px-6 text-center">
        {/* Tiny tracked sans label vs. the marker-font hero below -- the
            "font contradiction" DESIGN.md calls for. */}
        <p className="mb-2 font-sans text-xs uppercase tracking-[0.06em] text-faint">
          OmniGate
        </p>
        <AskScreen />
      </main>
    </div>
  )
}

export default App
