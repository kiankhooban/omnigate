# OmniGate — Product & Architecture Spec

> Natural-language single-cell analysis. A scientist types a biology question in plain English; Claude writes Scanpy code; it runs in a sandbox on a real dataset; the app shows the code it wrote, the resulting plot, the computed numbers, and a plain-English interpretation. On error, Claude reads the traceback and fixes its own code. When the data cannot answer, it says so instead of fabricating.

Event: Built with Claude: Life Sciences (Anthropic x Gladstone), Build track, July 2026.
Owner: Kian Khooban (orchestrator/reviewer). This chat/session builds OmniGate end to end.

## 1. The one-sentence pitch
OmniGate turns a plain-English biology question into a real, executed single-cell analysis: Claude writes the Scanpy code, it runs on real data, and you get the actual plot and numbers with the code shown, so the answer is computed and verifiable, not generated.

## 2. Why this is a tool, not a Claude wrapper (the defensible core — do not lose this)
This distinction is the entire reason the project exists. Protect it in every decision.

- **Compute, not generate.** Plain Claude (or ChatGPT) will *describe* an answer as text: unverifiable, hallucination-prone, and confounded by memorization of public datasets. OmniGate makes Claude *write code that executes on the user's real data*. The result IS the analysis. If the code is wrong, the plot is visibly wrong, not silently fabricated.
- **A chat cannot run Scanpy on your dataset and hand you a real UMAP.** OmniGate can. That is the moat.
- **The pain is real and documented.** Wet-lab scientists generate single-cell data and wait weeks in the bioinformatics queue for someone to write clustering/DE/scoring scripts. OmniGate collapses that to a sentence.
- **Honest by construction.** Numbers come from the data; the code is always shown; unanswerable questions fail transparently.

The riskiest parts are already de-risked by `reference/omnigate_prototype.py` (a working CLI proving all of the above). See §9.

## 3. Users and the core loop
User: a bench or computational biologist with a single-cell dataset and a question.

Loop:
1. User picks a dataset (3 preloaded to start) and types a question in plain English.
2. Backend builds a compact, honest schema card of the dataset (shape, obs columns + example values, gene-symbol note, normalization state).
3. Claude (the code-writer) is given the schema + question + a strict contract and returns a single Python code block that must define `result` (a JSON-serializable dict) and save one figure.
4. The code runs in a **sandboxed executor** on the real AnnData. On exception, the traceback is fed back to Claude, which returns corrected code (agentic debug loop, up to N attempts).
5. On success, a short Claude call turns the computed `result` into a 2-3 sentence plain-English interpretation for a non-expert.
6. Frontend shows: the code Claude wrote (streamed live), the plot, the computed stats readout, the interpretation, and controls (show/hide code, re-run, download figure).

## 4. What ships (scope for the hackathon)
MUST:
- 3 preloaded real datasets (immune CRISPR KO screen, drug screen, UPR CRISPRi) with a dataset picker.
- Open-ended question input + floating example-query cards that seed real questions.
- The full engine: schema card -> Claude code-gen -> sandboxed execute -> self-debug loop -> interpretation.
- Live streaming of Claude writing the code (SSE), then run status (running / retrying on error / done), then the plot + stats + interpretation.
- The code is always viewable (trust). A "reproducible: this ran on real data" affordance.
- Honest failure: unanswerable questions produce a stated "cannot compute" result, not a fabricated plot.
- The design system in `docs/DESIGN.md`.

SHOULD (if time):
- Upload-your-own `.h5ad` (the killer "it works on MY data" moment). Guard file size.
- A history strip of prior questions in the session.

CUT for v1:
- Auth, persistence across sessions, multi-user, cloud deploy hardening.

## 5. Architecture
Two processes, one repo.

### 5.1 Backend — Python FastAPI (`server/`)
Python because the execution engine is Scanpy/Anndata and the Anthropic Python SDK. Reuse `reference/omnigate_prototype.py` as the engine core (it already does schema card + code-gen + execute + self-debug + honest-failure).

Endpoints:
- `GET /api/datasets` -> list of preloaded datasets (id, label, cell_type, n_cells, n_genes, one-line description).
- `POST /api/analyze` (SSE stream) body `{dataset_id, question}` -> emits events:
  - `code_delta` (streamed tokens of the code Claude is writing),
  - `code_done` (final code for attempt k),
  - `run_start`, `run_error` (traceback + attempt number), `run_retry`,
  - `result` (computed stats dict), `figure` (base64 PNG), `interpretation` (text),
  - `done` (attempts used) or `failed`.
- `POST /api/upload` (SHOULD) -> accept an `.h5ad` (size-capped), register as a temporary dataset.

Model config: code-gen and interpretation via the Anthropic Python SDK. Default code model `claude-opus-4-8` (credits are unlimited per the owner; correctness over speed). Interpretation `claude-sonnet-5`. Read `ANTHROPIC_API_KEY` from `.env` only; never log or echo it.

### 5.2 The sandboxed executor (the one thing to build carefully)
The prototype uses only a regex denylist and in-process `exec`; that is NOT a security boundary. Harden it:
1. **AST allowlist.** Parse the model code with `ast`. Reject if any `Import`/`ImportFrom` targets a module outside the allowlist: `{scanpy, anndata, numpy, pandas, scipy, sklearn, matplotlib, matplotlib.pyplot, math, statistics, json, re, collections, itertools, functools, warnings, leidenalg, igraph}`. Reject any `Name`/`Attribute` referencing `os, sys, subprocess, socket, shutil, pathlib, requests, urllib, open, eval, exec, compile, __import__`, or any dunder attribute (`__globals__`, `__builtins__`, `__subclasses__`, ...).
2. **Separate subprocess** (not the API process). Pass only the dataset path and OUT_PNG path. Set `matplotlib.use("Agg")`.
3. **Resource limits** via `resource.setrlimit` in the child: `RLIMIT_CPU` (~30s), `RLIMIT_AS` (~4GB). Plus a wall-clock timeout that kills the child.
4. **Working dir** = a per-request temp dir; the only file write allowed is the figure via `plt.savefig(OUT_PNG)`.
5. Document clearly (in UI and to judges) that true isolation (container / gVisor / Pyodide-in-browser) is the production path; this is demo-grade. Honesty about the sandbox is part of the pitch, not a weakness to hide.

### 5.3 Frontend — React + Vite + TypeScript + Tailwind (`web/`)
Same stack family as Cell Sandbox. Implements `docs/DESIGN.md`. Screens:
- **Ask screen:** central marker-font question ("what do you want to know?"), the command input, floating pastel example-query cards (Kinetic style) with handwritten annotations, dataset picker, black pill "Run analysis ->" CTA.
- **Result screen:** live-streamed code panel (mono, syntax-highlighted, watch Claude type), then the figure (large), a computed-stats readout (mono -> formatted), the serif interpretation headline + body, and controls. On error mid-run, show the retry visibly ("hit an error, fixing it..." with the traceback collapsible) — the self-correction is a feature to show, not hide.

## 6. Datasets (preloaded, in `data/raw/`)
Real scPerturb data (Zenodo 7041849, Peidli et al. 2024). Subsets already copied in.
- `papalexi_full.h5ad` — THP-1 monocytes, CRISPR KO screen (control plus 10 interferon-pathway knockouts: IRF1, IFNGR1, IFNGR2, STAT2, IRF7, ATF2, ETV7, MARCH8, CAV1, PDL1; non-targeting guides NTg5/NTg7). Immune / interferon biology. Best default demo (interferon questions are vivid). Capped per perturbation (seed=42) to stay under the sandbox 30s CPU limit.
- `sciplex2_subset.h5ad` — A549 lung adenocarcinoma, drug screen (Dexamethasone, SAHA, etc. at doses). Drug-response / dose questions.
- `adamson_subset.h5ad` — K562, Perturb-seq CRISPRi, unfolded protein response (DDIT3/CHOP, etc.).
Expose each dataset's real schema; never hardcode answers.

## 7. Honesty guardrails (Gladstone judges are computational biologists)
- Always show the executed code. The result is only as trustworthy as the code, so make the code first-class.
- Real data only. No synthetic fallback presented as real.
- Honest failure: if the question needs metadata the dataset lacks (dose, timepoint, a missing gene), the analysis must state that and either skip the figure or draw a clearly-labeled "cannot compute / shown instead" panel. Never fabricate. (The prototype already does this — see §9 Test 2.)
- Confidence/limits: surface when a gene isn't present, when a group is tiny, when normalization state was assumed.

## 8. The 90-second demo
1. "This runs real bioinformatics from a plain-English question." Pick the immune dataset.
2. Type "Which knockout most strongly reduces the interferon response?" Watch Claude write Scanpy live -> real bar chart -> "IFNGR1 knockout collapses the ISG program."
3. Harder: "Cluster the cells and find which cluster is enriched for IFNGR1 cells." Watch PCA/Leiden/enrichment run -> real UMAP + enrichment.
4. Trust move: trigger (or show) a self-correction — an error caught and fixed live.
5. Honesty move: ask something the data can't answer (a dose-time course on the KO dataset) -> it refuses to fake it and says why.
6. (Stretch) Upload a fresh `.h5ad` and ask a question -> it works on data it has never seen.

## 9. What is already proven (reference/omnigate_prototype.py)
A working CLI that, given only a dataset schema and a plain-English question:
- Wrote runnable Scanpy for two different questions, first try (ISG scoring; PCA->Leiden->enrichment), producing real plots and correct biology (IFNGR1 KO reduces the ISG program; IFNGR1 cells segregate into their own clusters ~6x enriched).
- Recovered cleanly from a genuine execution error (truncated code -> real SyntaxError -> traceback fed back -> success on attempt 2).
- Failed honestly on an unanswerable question (asked for a dose-time course the dataset lacks -> stated it cannot be computed, drew a labeled fallback, did not fabricate).
- Was robustly defensive (handled a referenced-but-missing obs column without erroring).
Build the product engine by hardening and wrapping this file; do not start the engine from scratch.

## 10. Out of scope / explicitly deferred
- Cell Sandbox (a sibling project in `~/Desktop/cell-sandbox`) is being refined in a separate session. Do not touch it. OmniGate is standalone in `~/Desktop/omnigate`.
- Production-grade sandboxing beyond §5.2 (document, don't build).
- Model fine-tuning; OmniGate uses base Claude via the API.
