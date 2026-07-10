import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'

// Offline fonts (fontsource, bundled -- no network at runtime).
// Display serif: Prata (elegant high-contrast Didone) to match the IWC
// reference's refined luxury headlines.
import '@fontsource/prata/400.css'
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
