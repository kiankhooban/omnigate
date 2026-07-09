/**
 * Task 8 base shell: proves the design foundation (tokens, offline fonts,
 * grain + glow texture, the serif/tiny-sans "font contradiction"). No
 * routing, state, or API calls yet -- those land in Tasks 9-14.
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
        {/* Proof-of-typography block: tiny tracked sans label vs. big serif display.
            This is the "font contradiction" DESIGN.md calls for. */}
        <p className="mb-4 font-sans text-xs uppercase tracking-[0.06em] text-faint">
          OmniGate
        </p>
        <h1 className="max-w-3xl text-balance font-display text-[clamp(2.5rem,6vw,4rem)] font-medium uppercase tracking-[0.02em] text-ink-strong">
          Ask your data anything
        </h1>
      </main>
    </div>
  )
}

export default App
