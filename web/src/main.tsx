import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'

// Offline fonts (fontsource, bundled -- no network at runtime).
// Display serif: Cormorant (elegant high-contrast serif) to match the IWC
// reference's refined Canela-like headlines.
import '@fontsource-variable/cormorant/index.css'
// Body / UI sans
import '@fontsource-variable/inter/index.css'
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
