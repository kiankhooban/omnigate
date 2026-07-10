# OmniGate — Design System

> Fusion of two references the owner chose. BASE: the IWC medical-financial editorial system (deep navy on powder blue, high-contrast serif display, soft grainy blue glows, generous whitespace, two-tone navy panels on powder surrounds). PERSONALITY: the Kinetic layer (a hand-drawn marker font for the hero question, floating soft-pastel example cards with handwritten annotations, a black pill CTA). The base gives scientific credibility; the personality makes "ask your data anything" feel inviting. Both must read as one coherent product, not two glued together.

Register: a premium editorial-clinical instrument with a warm, human "ask me" front door.

## Reference intent (from the owner's images)
- IWC images (navy/powder, serif): "for the general design I would still go with exactly this: color, color distribution, fonts, and font contradictions."
  - Deep navy is the primary ink and brand; powder blue is the ground. Two-tone: navy focal panels framed by powder chrome, and vice versa.
  - Big high-contrast SERIF display headlines (e.g. "LOCAL ROOTS GROWING GLOBAL", "RESIDENTS & FELLOWS", "RETIREMENT PLANNING"), often uppercase, set against tiny tracked sans labels ("OUR STORY", "HIGHLIGHTED SERVICES", "SOLUTIONS"). This serif-vs-tiny-sans is the "font contradiction" the owner wants.
  - Inline emphasis by COLOR: a lighter blue for the emphasized clause inside navy body text (e.g. "prevention is the best medicine" rendered in a lighter blue). Reuse this.
  - Soft grainy radial-gradient blue glows bleeding from edges; blue duotone imagery; dotted sine-wave connectors.
- Kinetic image (marker font): "not medical, but I found it cool, especially the font — make it part of our tool."
  - A hand-drawn MARKER font for one big hero question ("what's your growth goal?" -> our "what do you want to know?").
  - Floating soft-pastel cards (blue, peach, green, purple) around a central input, each with a tiny tracked label chip and a short title, plus handwritten annotations pointing at them ("built for speed", "your niche, amplified", "fully managed").
  - A solid black pill CTA with a circular arrow ("Start Your Engine ->" -> our "Run analysis ->").

## Principles
1. Credible base, human front door. Navy/powder editorial seriousness carries the science; the marker hero + pastel cards carry the invitation. Never let the playful layer undercut trust in the result view — results are rendered in the serious editorial system.
2. Whitespace and type do the work. Restrained color, hairlines over heavy chrome, lots of air (the IWC images are ~60% whitespace).
3. Show the work. Code and numbers are first-class, in mono, always legible.
4. Crisp, not muddy. Grain and glow are subtle texture, never blur that hides content.

## Color (OKLCH)
Light theme. Tokens on `:root`:
```css
--bg:         oklch(0.965 0.012 240);  /* powder near-white page */
--surface:    oklch(0.935 0.022 242);  /* powder-blue cards/panels (~#D5E8F0) */
--surface-2:  oklch(0.900 0.030 244);  /* insets, chips */
--hairline:   oklch(0.820 0.040 245);  /* 1px borders */
--ink:        oklch(0.330 0.120 264);  /* primary navy text/brand (~#1B3A8F/#204287) */
--ink-strong: oklch(0.270 0.120 265);  /* deepest navy: display headings, navy panels */
--muted:      oklch(0.500 0.075 262);  /* secondary navy-gray (>=4.5:1 on --bg) */
--faint:      oklch(0.585 0.055 260);  /* labels / large text only (>=3:1) */
--accent-blue:oklch(0.640 0.130 250);  /* the lighter-blue inline emphasis from IWC */

/* Data signal pair (for plots/state): cool baseline, warm change. Warm ONLY in data. */
--cool:       oklch(0.520 0.115 258);  /* navy-blue: baseline / down */
--warm:       oklch(0.640 0.150 38);   /* muted terracotta: changed / up */

/* Kinetic pastel card tints (soft, low-chroma; used ONLY on example cards) */
--card-blue:  oklch(0.930 0.045 245);
--card-peach: oklch(0.925 0.045 60);
--card-green: oklch(0.930 0.050 150);
--card-purple:oklch(0.925 0.050 300);

--cta:        oklch(0.180 0.010 260);  /* near-black pill CTA (Kinetic) */
--focus-ring: oklch(0.330 0.120 264 / 0.5);
```
Rules:
- Navy (`--ink`/`--ink-strong`) is brand, primary action outline, and focus. Warm appears ONLY as a data signal in plots, never as chrome.
- Inline emphasis inside navy text uses `--accent-blue` (the lighter blue), matching IWC. Do NOT use gradient text (banned).
- Pastel card tints are reserved for the floating example cards on the Ask screen. They do not appear in the result view.
- Verify contrast: body >=4.5:1, large/label >=3:1 against `--bg`/`--surface`. The lighter `--accent-blue` on powder must still pass; if borderline, use it only at large sizes.

## Typography — 4 roles (display serif + body sans + mono data + marker accent)
- **Display (headlines, result titles, interpretation headline):** a high-contrast editorial serif. Default **Newsreader** variable (offline via `@fontsource-variable/newsreader`), weight ~500-620, letter-spacing >= -0.02em, `text-wrap: balance`. The IWC reference is a higher-contrast Didone/transitional; if a closer match is wanted, **Spectral** or **Source Serif 4** are acceptable offline alternatives. BANNED (taste-skill): Fraunces, Instrument Serif, Playfair as the default. Uppercase serif is on-brand for big statements (IWC does this); keep tracking >= 0.01em when uppercased.
- **Body / UI (labels, buttons, controls, paragraphs):** **Inter** variable (`@fontsource-variable/inter`). Fallback `system-ui`.
- **Data / code (the Scanpy code, DE scores, coordinates, counts, provenance):** **IBM Plex Mono** (`@fontsource/ibm-plex-mono`). The streamed code panel uses this.
- **Marker accent (the ONE hero question + handwritten annotations only):** a hand-drawn marker font. Options, pick the closest to Kinetic: **Caveat** (variable, clean marker), **Kalam**, or **Gochi Hand** (fatter). Default **Caveat** for annotations and a bolder marker for the hero. Use ONLY for: the hero question and the small handwritten pointer notes ("<- try this", "your data, answered"). NEVER in controls, code, data, or result body. Keep it to 1-2 uses per screen or it turns gimmicky.

Type scale (rem, product ratio ~1.2): 12 label, 14 body, 16 emphasis, 20 sub-head (serif), 30-40 display (serif). The hero marker question can be large (clamp max ~4rem). Hero clamp ceiling <= 6rem. Uppercase only for short labels (<=3 words), tracked 0.06em, in Inter, `--faint` — this is the tiny-sans that contrasts the serif.

## Layout
- **Ask screen (Kinetic-inspired):** centered composition. Marker hero question near center-top; the command input directly under it (rounded, soft, generous padding, magnifier icon, placeholder like "e.g. which knockout kills the interferon response?"); 3-4 floating pastel example cards positioned around the input (asymmetric, like Kinetic), each with a tiny tracked label chip + short title + one handwritten annotation nearby; dataset picker as a quiet segmented control; black pill CTA at bottom center. Lots of whitespace. Subtle grainy glow blobs behind.
- **Result screen (IWC-inspired):** editorial workspace. A navy or powder panel holds the figure (large, framed by hairline); the streamed code panel is a mono card (collapsible); the interpretation is a serif headline + Inter body with a tiny "INTERPRETATION" tracked label; the computed-stats readout is a clean mono/table block. Two-tone: consider a deep-navy panel for the figure with powder surrounds, or vice versa. Controls (show/hide code, re-run, download) as quiet pill buttons.
- Radius: cards 12-16px, pills full. Shadows subtle and tinted to the background hue; never pure-black drop shadow, never ghost-card (1px border + wide shadow together). Hairlines preferred.
- Grid over flex-math; `min-h-[100dvh]` for full-height; contain to `max-w-[1400px]`.

## Texture & depth (what makes the references feel premium)
1. **Soft gradient glow blobs:** 1-3 large, very soft radial-gradient blue blobs bleeding from edges, low opacity (~0.10-0.20), heavily blurred, `pointer-events-none`, behind content. On navy panels use a lighter powder/cyan glow.
2. **Film grain:** one fixed full-screen `pointer-events-none` grain overlay (SVG feTurbulence or tiled PNG data-URI) at ~0.03-0.05 opacity.
3. **Two-tone composition:** navy focal panels framed by powder chrome (and the reverse), per IWC.
4. **Dotted connectors (optional):** the IWC dotted sine-wave line can connect the example cards to the input, echoing the reference — quiet, hairline, `--faint`.

## Motion (emil craft; calm; 150-250ms; runs are the exception)
- Easing: UI `--ease-out: cubic-bezier(0.23,1,0.32,1)`; on-screen movement `--ease-in-out: cubic-bezier(0.77,0,0.175,1)`. Never `ease-in` on UI.
- Press states: interactive elements `:active { transform: scale(0.97) }` (~120-160ms). The black pill CTA must feel physically pressed.
- Entrances start `scale(0.96)` + `opacity:0`, never `scale(0)`. Example cards float in with a tiny stagger (40-60ms) and may have a very subtle idle drift (respect reduced-motion).
- **The live code stream is the signature motion:** Claude's code types into the mono panel token-by-token (from the SSE `code_delta` events). On an error->retry, animate a calm status change ("caught an error, fixing it...") and let the corrected code type in. This self-correction moment is the demo's heart; make it legible and unhurried.
- Figure reveal ~200-300ms fade+rise once the run completes.
- Reduced motion required: snap instead of tween; instant code (show final, no typing); static grain/glow.

## The result view details
- **Code panel:** IBM Plex Mono, syntax-highlighted (a lightweight highlighter; do not pull a heavy IDE lib), line numbers optional, collapsible with the code shown by default (trust). A small "ran on real data" affordance.
- **Figure:** the actual PNG from the executor, large, hairline frame, downloadable.
- **Stats readout:** the `result` dict rendered as a clean key/value or small table in mono; highlight the headline number.
- **Interpretation:** serif headline (the answer in one line) + Inter body (2-3 sentences), with the tiny tracked "INTERPRETATION" label. This is the only place Claude's prose appears; keep it grounded in the computed `result`.

## Bans (enforced)
No gradient text, no side-stripe borders, no ghost-card, no over-round (>16px on cards), no marketing buzzwords, no em dashes, no all-caps body, marker font outside its two allowed uses, warm color as chrome, pastel card tints outside the example cards. Keep one accent, one radius scale, one grain, across all screens.

(Two bans were RELAXED in the 2026-07-10 redesign below: glassmorphism and the Fraunces/Playfair display ban. See that section.)

---

## 2026-07-10 IWC redesign (v2) — supersedes the specific bans it names

Owner instruction: "make our website as identical to [IWC] as possible." The built app was a flat, low-contrast sketch of the IWC system; this pass pushes it to the reference's full richness. Signed-off decisions: Fraunces display, a live REAL-cell point-cloud hero, full frosted-glass panels. All tokens/principles above still hold except where this section overrides.

### Display font
- **Display serif is now Fraunces** (`@fontsource-variable/fraunces`), a high-contrast variable Didone, to match IWC's caps headlines. This OVERRIDES the taste-skill ban on Fraunces/Playfair, on the owner's explicit "identical" instruction. Newsreader is retired.
- The optical/SOFT/WONK axes are driven in `index.css`: `.font-display { font-variation-settings: 'opsz' 144, ... }` for the full display cut; `.display-caps` adds `text-transform: uppercase` + `letter-spacing: 0.012em` for the IWC caps move. Keep the literal JSX text lowercase (CSS uppercases it) so accessible names / tests are unchanged.

### Frosted glass (glassmorphism ban relaxed)
- IWC's floating cards are frosted glass, so glassmorphism is now ALLOWED, tastefully: `.frost` = translucent powder fill (`color-mix`) + `backdrop-filter: blur(16px)` + hairline + soft navy-tinted shadow. `.frost-navy` is the deep-navy statement variant. Blur is on the panel backdrop only, never the content (the "crisp, not muddy" principle still binds).

### Ground commitment (locked 2026-07-10): navy front door, powder workspace
- Owner rejected a navy panel floating on a powder page ("who put a different color in the middle") and required committing each page to ONE ground. Final system, matching IWC's two-tone-across-pages:
  - **Front door (Ask + Predict input) = deep-navy ground** (`.bg-navy-ground`, a radial navy gradient). The real-cell cloud is the ambient ground in glowing LIGHT points (`PointCloud tone="light"`); hero/label/marker are light (`.on-navy` / `.on-navy-muted` / `.on-navy-faint` / `.accent-on-navy`); the command bar, dataset picker, example cards, mode toggle, and CTA are LIGHT frosted/solid panels floating on the navy (IWC's floating-panel treatment). CTA is a solid light pill (a near-black pill is invisible on navy).
  - **Workspace (Result, Predict output, Self-audit) = powder ground** (the existing light editorial base). The figure/code/stats read best on light. Navy is used only for accent panels and, notably, the **Self-audit rendered as a deep-navy statement band** (IWC's "RISK CAN'T BE ELIMINATED" hero move).
- Verify frosted panels in a REAL browser: headless Chrome with `--disable-gpu` under-renders `backdrop-filter` and makes `.frost` look muddy; it is clean in a real browser (confirmed in Dia).

### Signature hero: real-cell point cloud
- `public/cells.json` = ~3500 GENUINE papalexi cells projected to 2D (PC1/PC2 of log1p-normalized top-1000-HVG counts, extracted once from `papalexi_subset.h5ad`). `PointCloud.tsx` renders them on a canvas (`tone` prop: `light` for navy grounds, `dark` for powder) with slow per-point drift + a breathing scale, edge-masked into the ground. This is real data used as atmosphere, not a claimed measurement, so it does not touch the moat. The marker font (Caveat) is demoted from the hero to one small handwritten note.

### New shared primitives
- `GlowField.tsx` — the ambient blue glow blobs (powder + navy variants), drifting; mounted once globally in `App.tsx` behind every screen.
- `SectionLabel.tsx` — the IWC numbered tiny-sans caption (`01 / MECHANISM`), the "font contradiction" partner to the Fraunces headline.
- `useReveal.ts` — IntersectionObserver scroll-reveal (adds `is-visible` → `rise-in`); reduced-motion-safe.
- Motion additions in `index.css`: `rise-in`/`.reveal`, `headline-in`/`.animate-headline`, `blob-drift`/`.animate-blob`.

### Rollout status
- DONE: foundation (Fraunces, tokens, frost/reveal/glow/navy CSS), primitives (GlowField, PointCloud, SectionLabel, useReveal), and the **full navy front door** (Ask + Predict input) with the real-cell cloud ground, verified in a real browser and pushed (HEAD `ba3658f`+).
- TODO (next chunk): roll the powder editorial IWC treatment across the workspace, ResultScreen shell + FigureView + CodePanel + StatsReadout + Interpretation + ControlPanel + PriorTurnStrip + RefineInput, then PredictScreen + PredictionCard + DeGeneChart, then AuditPanel rendered as the **deep-navy statement band**. Apply: numbered `SectionLabel` on each panel (01/FIGURE, 02/CODE, 03/RESULT, 04/INTERPRETATION), larger Fraunces headline, frosted/hairline panels, inline `--accent-blue` emphasis in the interpretation serif line. DE chart keeps `cool`/`warm` data semantics exactly. Verify each with a real Analyze/Predict run screenshot (headless Chrome for layout, real browser for frost).
