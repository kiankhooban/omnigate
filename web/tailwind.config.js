/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        bg: 'var(--bg)',
        surface: 'var(--surface)',
        'surface-2': 'var(--surface-2)',
        hairline: 'var(--hairline)',
        ink: 'var(--ink)',
        'ink-strong': 'var(--ink-strong)',
        muted: 'var(--muted)',
        faint: 'var(--faint)',
        'accent-blue': 'var(--accent-blue)',
        cool: 'var(--cool)',
        warm: 'var(--warm)',
        'card-blue': 'var(--card-blue)',
        'card-peach': 'var(--card-peach)',
        'card-green': 'var(--card-green)',
        'card-purple': 'var(--card-purple)',
        cta: 'var(--cta)',
        'focus-ring': 'var(--focus-ring)',
      },
      fontFamily: {
        display: ['"ITC Garamond Narrow"', 'ui-serif', 'serif'],
        sans: ['"Helvetica Neue"', 'Helvetica', 'Arial', 'system-ui', 'sans-serif'],
        mono: ['"IBM Plex Mono"', 'ui-monospace', 'monospace'],
        marker: ['"Caveat Variable"', 'cursive'],
      },
      transitionTimingFunction: {
        out: 'var(--ease-out)',
        'in-out': 'var(--ease-in-out)',
      },
      maxWidth: {
        content: '1400px',
      },
    },
  },
  plugins: [],
}
