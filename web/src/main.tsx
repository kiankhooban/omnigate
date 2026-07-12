import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'

// Offline fonts. Display serif is self-hosted ITC Garamond Std Light Narrow
// (the exact IWC reference face); its @font-face lives in index.css.
// Body / UI sans: system Helvetica stack (see tailwind.config.js fontFamily.sans),
// not a bundled font -- no webfont file shipped, no license to redistribute.
// Data / code mono
import '@fontsource/ibm-plex-mono/400.css'
import '@fontsource/ibm-plex-mono/600.css'
// Marker accent (hero question + handwritten annotations only)
import '@fontsource-variable/caveat/index.css'

import './index.css'
import App from './App.tsx'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
