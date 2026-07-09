# OmniGate: run it locally

Prereqs (already set up on this machine): `uv`, `node`/`npm`, and `.env` in the repo root holding `ANTHROPIC_API_KEY` (perms 600, gitignored).

## Start it (two terminals)

Terminal 1: backend (FastAPI, port 8000)
```
cd ~/Desktop/omnigate/server && uv run uvicorn app:app --port 8000
```
Wait for `Application startup complete`.

Terminal 2: frontend (Vite dev server, port 5173)
```
cd ~/Desktop/omnigate/web && npm run dev
```

Then open http://localhost:5173 in your browser.

Stop either server with Ctrl+C in its terminal.

## What to try

Pick a dataset (papalexi = the immune interferon KO screen, the best demo), type a question, click "Run analysis". Good questions:

- "Which knockout most reduces the interferon response?"  (scores the ISG program per perturbation; triggers the label-permutation negative control)
- "Which genes separate STAT2 knockout from control?"     (a DE gene list; triggers the DE-gene-list false-positive-floor control)
- "Cluster the cells and find the odd population."         (PCA/Leiden/UMAP)
- Honest-failure probe: "How does the response change across doses over time?" on papalexi (which has no dose or time metadata). It should say it cannot compute that, show a labeled fallback, and NOT fabricate a plot.

## What to expect

- Claude writes the Scanpy code live, token by token (Opus, so the first tokens take a few seconds).
- The code runs sandboxed on the real data. Clustering/DE can take ~10-40s. A wall-clock timeout is 45s.
- Then: the figure, a computed-stats readout, a plain-English interpretation, and (when applicable) a negative-control panel that tries to falsify the result.
- On a code error, the app shows "caught an error, fixing it..." and Claude retries (the self-correction).

## When something breaks (it will, this is the first live run)

- Backend terminal: full Python tracebacks, run timings, and the sandbox child errors print here.
- Browser DevTools console (Cmd+Option+J): frontend/SSE errors print here.
- Copy whatever you see (backend traceback and/or console) and hand it back for a fix.

Note: this is demo-grade sandboxing (documented in the UI and SPEC). Run it locally only; do not expose it to the internet.
