# OmniGate Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: use superpowers:subagent-driven-development to execute this plan task-by-task (fresh implementer per task, review between). Steps use `- [ ]`.

**Goal:** Ship OmniGate — a web app where a plain-English biology question becomes real, executed Scanpy analysis (code shown, plot + numbers + interpretation), with a self-debug loop and honest failure.

**Architecture:** Python FastAPI backend (the execution engine, seeded by `reference/omnigate_prototype.py`) + React/Vite/TS/Tailwind frontend (`docs/DESIGN.md`). SSE streams Claude writing code live, then run status, then the result.

**Tech Stack:** Python 3.12 + uv, FastAPI, uvicorn, anthropic (Python SDK), scanpy/anndata/numpy/pandas/scipy/scikit-learn/matplotlib/leidenalg/igraph. React 18 + Vite + TypeScript + Tailwind v3 (pinned) + zustand + @fontsource.

## Global Constraints
- **Compute, not generate.** The result is code that ran on real data. Never present model prose as the computed answer. The code is always viewable in the UI.
- **The engine is already proven.** Port and harden `reference/omnigate_prototype.py`; do not rewrite the code-gen/execute/debug logic from scratch. It handles schema card, code-gen, execute, self-debug, and honest failure.
- **Sandbox = AST allowlist + separate subprocess + `resource` rlimits + wall-clock timeout + matplotlib Agg** (SPEC 5.2). This is demo-grade; say so in the UI. It is NOT production isolation.
- **API key only from `.env`.** Never log, echo, print, or commit `ANTHROPIC_API_KEY`. `.gitignore` already excludes `.env`.
- **Tests must pass with NO API key** by mocking the Anthropic client. Only manual/live checks may use a real key.
- **Real data only.** No synthetic data presented as real. Honest failure when the dataset cannot answer.
- Models: code-gen `claude-opus-4-8` (credits unlimited; correctness first), interpretation `claude-sonnet-5`.
- Follow `docs/DESIGN.md`. No em dashes. No marketing buzzwords. Reduced-motion required.
- Commit + push after each task.

## Handover directive (2026-07-08) — read before resuming
Source: `output/OmniGate-Agent-Handover-2026-07-08.md` (verified, in the Brain vault; do NOT write to that vault). Changes to this plan, encoded here so they survive context compaction:
1. `/api/upload` is DEFERRED to Phase D (after Task 14, may be dropped): demo-hazardous (arbitrary judge `.h5ad` with unseen obs/gene/control labels, live) and it mutates the dataset registry at runtime. Not worth it before the demo path exists.
2. NEW Task 7 = automatic negative control (falsification beat), the sharpest expression of compute-not-generate. It extends the result schema, so it lands BEFORE the frontend.
3. Build Phase B mode-aware (see the Phase B note): the store needs a `controlling` phase, and the result shell must host three result types (analysis; analysis + attached negative control; prediction + audit). Do not build a single-purpose shell.
4. Phase C gets a third audit arm that measures the pipeline actually shipped (Claude neighbor-selection), plus corrected atlas facts. See the amended `docs/PHASE-C-PREDICT-AND-AUDIT.md`.
5. `claude-opus-4-8` is a VALID model id (Opus 4.8), used deliberately. Do not "fix" it.

## File Structure
```
server/
  pyproject.toml            # uv project (backend deps)
  datasets.py               # dataset registry + schema_card()
  sandbox.py                # validate_code() (AST) + run_in_subprocess()
  engine.py                 # generate_code(), analyze() loop, interpret()
  app.py                    # FastAPI: /api/datasets, /api/analyze (SSE), /api/upload
  tests/
    test_sandbox.py
    test_datasets.py
    test_engine.py
web/
  (Vite React TS Tailwind app; components below)
  src/index.css             # DESIGN.md tokens + fonts
  src/state/useOmni.ts      # zustand store
  src/lib/sse.ts            # SSE client for /api/analyze
  src/components/AskScreen.tsx, ExampleCard.tsx, DatasetPicker.tsx
  src/components/ResultScreen.tsx, CodePanel.tsx, FigureView.tsx,
                 StatsReadout.tsx, Interpretation.tsx
data/raw/                   # 3 subset .h5ad (already present)
reference/omnigate_prototype.py   # the proven engine (seed)
```

---

## Phase A — Backend engine

### Task 1: Backend scaffold + `/api/datasets`
**Files:** Create `server/pyproject.toml`, `server/datasets.py`, `server/app.py`, `server/tests/test_datasets.py`.
- [ ] uv project with deps listed in Tech Stack. `uv sync`.
- [ ] `datasets.py`: a `DATASETS` registry (id, label, path, cell_type, one-line description) for the 3 files in `data/raw/`, and `schema_card(adata) -> str` ported verbatim from `reference/omnigate_prototype.py` (the `schema_card` function). Add `load(dataset_id) -> AnnData` and `list_datasets() -> list[dict]` (id, label, cell_type, n_cells, n_genes, description).
- [ ] `app.py`: FastAPI app, CORS for the vite dev origin, `GET /api/datasets -> list_datasets()`.
- [ ] Test: `list_datasets()` returns 3 entries with correct ids and n_cells > 0; `schema_card` contains "obs columns" and the perturbation values.
- [ ] Verify: `uvicorn app:app` then `curl localhost:PORT/api/datasets` returns 3 datasets. Commit.

### Task 2: `sandbox.validate_code()` — AST allowlist (pure, TDD)
**Files:** Create `server/sandbox.py`, `server/tests/test_sandbox.py`.
- [ ] Write failing tests first: allowed imports (`scanpy, numpy, pandas, matplotlib.pyplot, sklearn, scipy, leidenalg, igraph, json, re, math, collections, itertools, functools, statistics, warnings, anndata`) pass; denied (`os, sys, subprocess, socket, shutil, pathlib, requests, urllib`) raise `UnsafeCodeError`; bare `open(`, `eval(`, `exec(`, `__import__`, and any dunder attribute (`__globals__`, `__builtins__`, `__subclasses__`) raise.
- [ ] Implement `validate_code(code: str) -> None` using `ast.walk`: inspect `Import`/`ImportFrom` module roots against an allowlist set; scan `Name` ids and `Attribute` attrs against a denylist; raise `UnsafeCodeError(msg)` on violation.
- [ ] Verify: `pytest server/tests/test_sandbox.py` green. Commit.

### Task 3: `sandbox.run_in_subprocess()` — isolated executor
**Files:** Modify `server/sandbox.py`; extend `test_sandbox.py`.
- [ ] `run_in_subprocess(code, dataset_path, timeout=45) -> {result: dict, figure_png_b64: str, stdout: str}`: writes the model code + a runner harness to a temp dir; spawns a child `python` that, in a preexec_fn, sets `resource.setrlimit(RLIMIT_CPU, 30)` and `RLIMIT_AS ~4GB`; the harness sets `matplotlib.use("Agg")`, loads the AnnData from `dataset_path` as `adata`, injects `sc, np, pd, plt, OUT_PNG`, `exec`s the (already `validate_code`-checked) code, then JSON-dumps `result` (sanitized) and confirms OUT_PNG exists; parent enforces a wall-clock timeout and kills on overrun; base64-encodes the PNG.
- [ ] Reuse the `sanitize()` and `run_code` contract shape from the prototype. `validate_code` is called before spawning.
- [ ] Tests: a known-good snippet (e.g. compute `result={'n': adata.n_obs}` and savefig) returns result + non-empty png; a `while True: pass` snippet is killed by timeout and raises; a snippet importing `os` is rejected by `validate_code` before running.
- [ ] Verify: green (these tests need no API key). Commit.

### Task 4: `engine.generate_code()` + `analyze()` self-debug loop (TDD, mocked Claude)
**Files:** Create `server/engine.py`, `server/tests/test_engine.py`.
- [ ] Port `CONTRACT`, `extract_code`, `load_key` from the prototype. `generate_code(client, schema, question, prior_messages) -> (raw_text, code)` calls the Anthropic client and pulls the text block (handle `ThinkingBlock`: join blocks where `type=="text"`).
- [ ] `analyze(client, dataset_id, question, max_attempts=4)` generator: builds schema card, loops attempts calling `generate_code` then `sandbox.run_in_subprocess`; on exception, appends the traceback as a user turn and retries (the prototype's loop). Yields structured events (see Task 6 contract) rather than printing.
- [ ] Tests use a FAKE client (no key): (a) client returns good code -> one success event with result+figure; (b) client returns truncated/broken code first, then good -> a run_error event then success on attempt 2; (c) client returns honest-failure code (no answerable data) -> success event whose `result` carries an `error`/`note` and the figure is a labeled panel. Assert the loop and events, not the biology.
- [ ] Verify: green with no key. Commit.

### Task 5: `engine.interpret()` — plain-English interpretation (TDD, mocked)
**Files:** Modify `server/engine.py`, `test_engine.py`.
- [ ] `interpret(client, question, result) -> str`: a `claude-sonnet-5` call turning the computed `result` dict into 2-3 grounded sentences; must not add claims beyond `result`. Test with a fake client asserting the prompt includes the result and the return is passed through.
- [ ] Verify green. Commit.

### Task 6: `/api/analyze` SSE streaming
**Files:** Modify `server/app.py`; add `server/tests/test_app.py`.
- [ ] `POST /api/analyze {dataset_id, question}` returns `text/event-stream`. Event contract (each `data:` is JSON `{type, ...}`):
  - `code_delta {text}` (streamed code tokens; use the SDK streaming API for the code-gen call),
  - `code_done {attempt, code}`,
  - `run_start {attempt}`, `run_error {attempt, traceback}`, `run_retry {attempt}`,
  - `result {result}`, `figure {png_b64}`, `interpretation {text}`,
  - `done {attempts}` or `failed {reason}`.
- [ ] Wire streaming code-gen into `analyze` (emit `code_delta` as tokens arrive). Keep the key server-side only.
- [ ] Test the event sequence with a mocked engine (no key): a normal run emits code_delta*..code_done, run_start, result, figure, interpretation, done; an error run includes run_error + run_retry before success.
- [ ] Verify: unit test green; manual live check with a real key produces the stream. Commit.

### Task 7: Automatic negative control (falsification beat) [engine]
> Inserted by the 2026-07-08 handover directive (`output/OmniGate-Agent-Handover-2026-07-08.md`). Replaces `/api/upload`, which is DEFERRED to Phase D (after Task 14, may be dropped).

**Files:** Modify `server/engine.py`; extend `server/tests/test_engine.py`.

Rationale: the product claim is "compute, not generate." The sharpest proof is Claude producing a result and then writing and running the analysis designed to destroy it. After a successful analysis whose `result` carries a score shift, Claude writes a second snippet that permutes the condition labels ~200 times, builds a null distribution of the score difference, and reports an empirical p-value. This EXTENDS the result schema, so it MUST land before the frontend (Tasks 8-14) renders that schema.

Verified constraints (measured 2026-07-08; do NOT re-derive or re-litigate):
- `sandbox.validate_code()` already ACCEPTS `np.random.default_rng`, `np.random.permutation`, and `for` loops (numpy is allowlisted, loop nodes unchecked, only dunders + bare `DENIED_NAMES` are rejected). Do NOT widen or touch the allowlist.
- A full-DE permutation null is INFEASIBLE: one `rank_genes_groups(wilcoxon)` on papalexi is ~8.4s, so 200x far exceeds the 45s wall clock. Do NOT build a DE-recompute null and do NOT raise the `run_in_subprocess` timeout.
- A SCORE-SHIFT null is effectively free: 200 label permutations of an already-computed per-cell score is ~0.02s. Build THIS one.

- [ ] After a successful run (after the `interpretation` event), when `result` carries a score shift, have the engine ask Claude (reuse `generate_code_stream`) for a control snippet that: permutes the condition label vector ~200 times, recomputes the mean difference of the already-computed per-cell score, returns `{observed, null_mean, null_sd, empirical_p, n_perm}`, AND saves its own figure to `OUT_PNG` (the child harness at `sandbox.py:189-192` requires BOTH a JSON-serializable `result` and a figure). Use a null histogram with the observed statistic marked; that figure is the demo.
- [ ] Emit new events from `engine.analyze` AFTER `interpretation` and before `done`: `control_start`, `control_result {result}`, `control_figure {png_b64}`. Reuse `generate_code_stream()`, `validate_code()`, `run_in_subprocess()` UNCHANGED. NO `app.py` change is required (`post_analyze` forwards any event dict via `json.dumps`).
- [ ] Best-effort and honest: if there is no score-shift result to falsify, or the control snippet fails after its retries, SKIP the control cleanly (still yield `done`; do not fail the whole analysis; never fabricate a p-value).
- [ ] Tests (mocked, key-free, same style as Tasks 4-6): the fake client returns a control snippet; assert `control_start`, `control_result` (carrying `empirical_p`/`n_perm`), `control_figure` are emitted after `interpretation` and before `done`; assert the skip path when `result` carries no score shift.
- [ ] Verify: `uv run pytest` green (no key). Commit.

---

## Phase B — Frontend

> **Build mode-aware (handover directive item 3).** The result view is NOT single-purpose. It must host three result types without a rewrite: (a) a plain analysis, (b) an analysis with an attached negative control (the `control_*` events from Task 7: a null-histogram figure + `{observed, null_mean, null_sd, empirical_p, n_perm}`), and (c) later, a prediction with a self-audit panel (Phase C). The store phase enum gains a `controlling` phase. Design the result shell and store around these three shapes now; do not build something you will tear apart when Phase C lands.

### Task 8: Web scaffold + design tokens + fonts
**Files:** scaffold `web/` (Vite React TS), `web/src/index.css`, tailwind config, `web/package.json`.
- [ ] Vite React TS; Tailwind v3 (pin, do NOT use v4). Install `@fontsource-variable/newsreader`, `@fontsource-variable/inter`, `@fontsource/ibm-plex-mono`, `@fontsource-variable/caveat` (marker). Map DESIGN.md OKLCH tokens to CSS vars + Tailwind colors; fonts: display=Newsreader, sans=Inter, mono=IBM Plex Mono, marker=Caveat.
- [ ] Base shell: powder bg, grain overlay, one glow blob, a serif H1 + tiny tracked label to prove the "font contradiction".
- [ ] Verify: shell reads navy-on-powder editorial; fonts load offline; `npm run build` passes. Commit.

### Task 9: Ask screen — hero, input, dataset picker, CTA (static)
**Files:** `web/src/components/AskScreen.tsx`, `DatasetPicker.tsx`, `App.tsx`.
- [ ] Centered marker-font hero question ("what do you want to know?"), command input (rounded, magnifier, placeholder from SPEC), quiet segmented dataset picker (loads `/api/datasets`), black pill "Run analysis ->" CTA with press state.
- [ ] Verify: matches DESIGN Ask-screen layout; dataset picker shows the 3 datasets; contrast holds. Commit.

### Task 10: Ask screen — floating example cards + annotations + texture
**Files:** `web/src/components/ExampleCard.tsx`; modify `AskScreen.tsx`.
- [ ] 3-4 floating pastel cards (blue/peach/green/purple tints) positioned asymmetrically around the input, each: tiny tracked label chip + short title + a handwritten (Caveat) annotation nearby ("<- try this"). Clicking a card fills the input with a real question. Add subtle glow blobs + optional dotted connector. Respect reduced-motion (no idle drift).
- [ ] Example questions (real, answerable on the default immune dataset): "Which knockout most reduces the interferon response?", "Cluster the cells and find the odd population.", "Which genes separate STAT2 knockout from control?"
- [ ] Verify: cards float, annotations read as handwriting, clicking seeds the input. Commit.

### Task 11: SSE client + store
**Files:** `web/src/lib/sse.ts`, `web/src/state/useOmni.ts`.
- [ ] `analyze(datasetId, question, handlers)` opens the SSE POST stream and dispatches typed events. zustand store holds: phase (`idle|streaming_code|running|retrying|controlling|done|failed`), current code (accumulated from code_delta), attempts, result, figure_b64, interpretation, control (`{result, figure_b64}` from the Task 7 `control_*` events, when present), error.
- [ ] Verify: against the live backend, a question drives the store through the phases. Commit.

### Task 12: Result screen — live code panel + run status/retry
**Files:** `web/src/components/ResultScreen.tsx`, `CodePanel.tsx`.
- [ ] CodePanel: IBM Plex Mono, code types in from `code_delta` (reduced-motion: show final instantly), lightweight syntax highlight, shown by default, collapsible. Run status line: "writing code..." -> "running..." -> on error a calm "caught an error, fixing it..." with the traceback collapsible, then the corrected code types in. This self-correction moment is the signature; make it legible.
- [ ] Verify: with a question that triggers a retry (or a forced one), the retry shows and resolves. Commit.

### Task 13: Result screen — figure + stats + interpretation + controls
**Files:** `FigureView.tsx`, `StatsReadout.tsx`, `Interpretation.tsx`; modify `ResultScreen.tsx`.
- [ ] FigureView: the decoded PNG, large, hairline frame, download button. StatsReadout: `result` dict as clean mono key/values or a small table, headline number emphasized. Interpretation: serif headline (one-line answer) + Inter body + tiny "INTERPRETATION" label. Controls: show/hide code, re-run, download.
- [ ] Negative-control panel (from Task 7 `control_*` events, when present): render the null-histogram figure and the falsification readout. IMPORTANT (user amendment 2026-07-08): render the control `result` dict GENERICALLY by iterating its keys (same treatment as the main StatsReadout). Do NOT hardcode `observed`/`null_mean`/`null_sd`/`empirical_p`/`n_perm` as fixed fields; the event contract is unchanged, but the panel must not assume those exact keys. Add a plain-English one-liner ("we tried to destroy this result by shuffling the labels 200 times; ..."). Present it as attached to the analysis, not a separate result. Absent gracefully when the run had no control (and show the `control_failed` reason honestly when that event arrives).
- [ ] Verify: a full run renders code + figure + stats + interpretation coherently in the IWC result aesthetic. Commit.

### Task 14: End-to-end wire, honest-failure UI, polish
**Files:** across `web/`.
- [ ] Wire Ask -> analyze -> Result. Honest-failure UI: when `result` carries an error/note, present it as a clear "this dataset can't answer that, here's why" state (not an error crash), still showing the labeled fallback figure. Reduced-motion pass. Empty/first-run state teaches the interface.
- [ ] Verify (live, real key): the 3 demo questions from SPEC 8 each produce a correct real result; the unanswerable dose-time question fails honestly; a self-correction is visible on at least one. `npm run build` passes; no console errors. Commit.

---

## Phase A2 — DE-gene-list negative control (engine; AFTER Task 14 live check, BEFORE Phase C)
> Added by user directive 2026-07-09. A SECOND negative control, for DE-gene-list results (the Task 7 score-shift control only fires on score-shift results). Do this after Task 14's live check passes.

**Files:** Modify `server/engine.py`; extend `server/tests/test_engine.py`.

Rationale: `_has_score_shift` currently SKIPS the control on any result that returns a gene list, which is EXACTLY where false positives live (a DE gene list looks impressive whether or not it is real). This control measures the false-positive floor by running the identical DE between two things that are known to be the same.

Verified facts (measured on papalexi_subset.h5ad; do NOT re-derive):
- Known-null control: rerun the IDENTICAL DE on `guide_id` NTg5 vs NTg7 (both non-targeting guides, both `perturbation == "control"`), subsampled to matched n per group.
- Measured at n=600/group: ~100 genes for the known-null (NTg5 vs NTg7), vs ~1,550 for IFNGR1 vs control. A random split of control cells returns 0. So the known-null number is the honest false-positive floor to report against the analysis's gene count.
- Emit into the EXISTING `control_result {result}` + `control_figure {png_b64}` contract (plus `control_start` / `control_failed`). Do NOT add new event types; the frontend already renders control results generically (Task 13 amendment).
- Honest failure when no known-null exists: `adamson_subset.h5ad` has NO control group at all, so the control cannot be computed there. Emit `control_failed {reason}` honestly, never a fabricated floor.

- [ ] Extend the applicability logic so a DE-gene-list result (a result carrying a gene list / DE output) routes to THIS control instead of being skipped. Keep the Task 7 score-shift control for score-shift results. A result may match one control path or neither.
- [ ] The DE-gene-list control (Claude writes it via `generate_code_stream`, runs via `run_in_subprocess`, reuse unchanged): rerun the SAME DE method the analysis used, but on NTg5 vs NTg7 (guide_id, both perturbation=="control"), subsampled to matched n (~600/group or the available min); return `result` with the known-null gene count, the observed analysis gene count for comparison, and n per group; save a figure (e.g. bar of observed vs known-null floor). Skip honestly (`control_failed`) when the dataset has no control group (adamson).
- [ ] Tests (mocked, key-free, fixture data with a control group + two guide labels): a DE-gene-list result routes to this control and emits control_start -> control_result (carrying the known-null count and the comparison) -> control_figure -> done; a dataset/result with no known-null emits control_start -> control_failed -> done; a score-shift result still uses the Task 7 control. Never a fabricated floor.
- [ ] Verify: `uv run pytest` green (no key). Commit.

---

## Notes for the executor
- Start at **Task 1**. The engine logic is proven in `reference/omnigate_prototype.py` — read it first; port `schema_card`, `CONTRACT`, `extract_code`, `sanitize`, the run/debug loop, and the honest-failure behavior. Your job is to harden the sandbox (Task 2-3) and wrap it in FastAPI + a UI.
- Keep the backend key-free in tests (mock the Anthropic client). Only Task 6/14 live checks use the real key from `.env`.
- If a task's design is ambiguous, prefer the DESIGN.md reference intent and the SPEC demo (§8) as the source of truth.
- Do not touch `~/Desktop/cell-sandbox` (a sibling project under separate active development).
- Per the 2026-07-08 handover directive: Task 7 is now the automatic negative control (engine); `/api/upload` is deferred to Phase D below. Build the frontend (Tasks 8-14) mode-aware per the Phase B note.

## Phase E — Data adds (real datasets; pure data, NO cell-sandbox feature ideas)
> Added 2026-07-09 after live testing + a cell-sandbox post-mortem. These are DATA-only adds. The cell-sandbox prediction/visual ideas are explicitly NOT imported here (see the Moat note at the bottom of this section). Files in data/raw/ are gitignored, so each add = copy/prep the file locally + update the datasets.py registry (committed) + a committed prep script for reproducibility.

Sizes/limits that govern every add: the sandbox reloads the whole AnnData per run and enforces a 45s wall-clock timeout + ~4GB memory. The unifying safety rule (from cell-sandbox's QC, which was correct): CAP CELLS PER GROUP, keep all conditions, seed=42, so no dataset can time out or OOM. VERIFY, do not assume: before shipping any add, run a representative heavy question (cluster+DE) through run_in_subprocess and confirm it finishes under the timeout.

Full source files live in ~/Desktop/cell-sandbox/data/raw/ (read-only; cell-sandbox is a dead project, copying data out is authorized). Measured contents (2026-07-09):
- FULL papalexi: 8984 cells, 16826 genes, 11 CLEAN perturbations (control + IRF1, IFNGR1, IFNGR2, STAT2, IRF7, ATF2, ETV7, MARCH8, CAV1, PDL1), guides incl NTg5/NTg7. Clean, small, fast.
- FULL sciplex: 24262 cells x 58347 genes, 5 drugs (Dex, Nutlin, SAHA, BMS, control), dose_value {0,0.1,0.5,1,5,10,50,100}. BIG: must cap cells.
- FULL adamson: 5768 cells x 35635 genes, MESSY perturbation labels: plasmid suffixes (SPI1_pDS255...), a construct 62(mod)_pBA581, nan rows, '*' (likely control, UNVERIFIED), nperts in {0,1,2}. 7 real KDs after cleaning.

### Task E1: Enrich papalexi to the full 11-perturbation file [APPROVED, do first]
**Files:** copy full papalexi into data/raw/; add scripts/prep_data.py entry; modify server/datasets.py registry; extend server/tests/test_datasets.py.
- [ ] Point the `papalexi` registry entry at the full file (control + 10 interferon KOs). No cleaning needed (labels already clean). Update the one-line description to reflect the richer perturbation set. n_cells/n_genes are read live, so they auto-update.
- [ ] A committed prep script documenting provenance (source path/DOI, any copy step) so the dataset is reproducible without shipping the gitignored file.
- [ ] Test: list_datasets shows papalexi with n_cells ~8984; schema_card contains the new perturbations (e.g. IFNGR2, IRF7, MARCH8). Keep the other 2 datasets' tests green.
- [ ] Verify (no key): time a representative cluster+DE snippet through run_in_subprocess on the new file; confirm < 45s. Commit + push.

### Task E2: Add sciplex full dose range, size-capped [APPROVED, do second]
**Files:** scripts/prep_data.py (stratified subsample); data/raw/; server/datasets.py; test_datasets.py.
- [ ] Prep script: load full sciplex, STRATIFIED subsample to ~6-8k cells keeping ALL 5 drugs and EVERY dose level (seed=42), save the capped file. Repoint the `sciplex2` registry entry; update description to note the real dose ladder (Dex, Nutlin, SAHA, BMS across doses 0.1-100).
- [ ] Test: sciplex2 shows the capped n_cells and dose_value present; schema_card lists the drugs + dose range.
- [ ] Verify: time a dose-response cluster/DE snippet through run_in_subprocess; confirm < 45s and no memory kill. Commit + push.

### Task E3 (GATED): Fix adamson from the full file
**Files:** scripts/prep_data.py (clean); data/raw/; datasets.py; test_datasets.py.
- [ ] INTEGRITY GATE (do NOT guess): verify that '*' is the non-targeting control in the Adamson/scPerturb source docs BEFORE using it. If unverifiable, do NOT ship adamson, or label its control explicitly "unverified". This is the one add with a correctness (not just performance) risk: mislabeling the control = the exact wrong-and-authoritative failure that killed cell-sandbox.
- [ ] Clean: strip `_pDSxxx` plasmid suffixes to gene symbols, drop `nan`, filter `nperts == 1`, drop/label the `62(mod)_pBA581` construct, map the verified control label to `control`. Yields 7 clean KDs + control.
- [ ] Test + time a heavy question. Commit + push (only if the control is verified).

### Task E4 (BIG, standalone; competes with Phase C for time): Gladstone CD4+ T-cell Perturb-seq
> Organizer-provided (CZI Virtual Cell Models, Marson lab), MIT-licensed, single-cell (drop-in modality), with a real time axis (Rest/8h/48h). NOT part of Phase C. Highest effort of the data adds; pick this OR Phase C, not both, given the deadline.
**Files:** scripts/prep_data.py (CZI download + subset); data/raw/; datasets.py; test_datasets.py.
- [ ] Full set is ~22M cells: unusable whole. Use the CZI CLI to download a slice, pick a coherent subset (a handful of well-covered gene targets + non-targeting controls, 1-2 timepoints to enable the time axis), cap cells (seed=42), QC.
- [ ] Teach datasets.py/schema_card its column names (guide assignment, stimulation condition). Ensure non-targeting guides are present so the DE-null control works.
- [ ] Unknowns to validate FIRST (verify, do not assume): CZI CLI setup/auth, download size/time, per-gene cell coverage (avoid underpowered comparisons). Commit + push.

Moat note (from the cell-sandbox post-mortem, durable): numbers on screen come from a Python expression, never a model token; trust fields computed server-side; failures always visible; no silent fallback; no keyword "verified" routing; no model-emitted DE numbers. These are data adds only and must not reintroduce any of those.

## Phase F — Refine loop (free-text conversational refinement)
> Added 2026-07-09 after live testing: the tool was one-shot (new question or re-run only). A scientist works iteratively ("now on log dose", "only the top 20 genes", "split by cluster"). This turns OmniGate into a session where every turn is executed code. On-thesis: a refine still writes code that runs on real data (compute-not-generate), and the negative controls + honest failure fire per turn. It is FREE TEXT (type any refinement), not a fixed button.

Design decisions (binding):
- A conversation THREAD: prior turns stay visible; a persistent free-text input continues the session; "new question" resets the thread; the dataset is fixed for a session.
- Each refine CONTINUES the analysis: the engine seeds code-gen with the prior turns (question + the code Claude wrote + the computed result) so the model writes NEW code building on the last, not a fresh start. Cap threaded history to a sane number of turns (e.g. last 3-4) to bound prompt size; log/note when older turns are dropped (no silent truncation, per the Moat note).
- Each turn is a full analysis (own code_delta stream, own result/figure/interpretation, own negative control, own honest-failure path). No model-emitted numbers; all trust surfaces unchanged.

### Task F1: Backend conversation threading (engine + endpoint)
**Files:** modify server/engine.py, server/app.py; extend server/tests/test_engine.py, test_app.py.
- [ ] Let `analyze` accept optional prior context (a list of prior turns: {question, code, result} or equivalent). When present, seed the code-gen `messages` with the prior turn(s) as context BEFORE the new instruction, so generate_code_stream builds on them. Keep the self-debug loop, controls, and honest failure per turn. Cap threaded turns (last N); if older turns are dropped, note it (do not silently truncate).
- [ ] `/api/analyze` accepts an optional `history` field alongside {dataset_id, question}. Same SSE event contract (a refine is just another analyze run). Key stays server-side.
- [ ] Tests (mocked, key-free): a refine request with prior context produces a new result whose code-gen prompt INCLUDES the prior question + prior code + prior result; a first-turn request (no history) behaves exactly as today; history cap drops oldest turns and is noted.
- [ ] Verify green (no key). Commit + push.

### Task F2: Frontend store + SSE for turns
**Files:** modify web/src/state/useOmni.ts, web/src/lib/sse.ts (if needed).
- [ ] Store holds a `turns` array (each turn = its own {question, code, result, figureB64, interpretation, control, phase, error}). A `refine(instruction)` action calls analyze with the accumulated history and appends a new in-progress turn, driving IT through the phases. `reset()`/new-question clears turns. Keep the single-run path working.
- [ ] Tests: driving a first turn then a refine yields two turns with correct per-turn state; the history sent on the 2nd call includes the 1st turn; reset clears.
- [ ] Verify green. Commit + push.

### Task F3: Frontend thread UI + free-text refine input
**Files:** modify web/src/components/ResultScreen.tsx; add a RefineInput/Thread component; frontend-design skill.
- [ ] Render the session as a thread: each turn shows its question, the code panel (collapsible), figure, stats, interpretation, and control panel, stacked in editorial style. A persistent free-text refine input at the bottom ("refine this analysis, e.g. redo on log dose") submits a refine. Auto-scroll to the newest turn. Reduced-motion respected. Confirm the exact visual shape with the owner before finalizing.
- [ ] Verify: a first question then a free-text refine (e.g. log-dose) renders two coherent turns; new-question resets; build + tests green; no console errors. Commit + push.

Moat note (unchanged): numbers on screen come from a Python expression, never a model token; failures always visible; no silent fallback.

## Phase D — Deferred / optional (after Task 14; may be dropped)

### Task 15 (SHOULD, DEFERRED): `/api/upload` an `.h5ad`
Deferred from Phase A by the 2026-07-08 handover directive. Do this ONLY after the full demo path (Tasks 1-14) works and is verified, and only if time permits. It is demo-hazardous (a judge-supplied `.h5ad` carries obs columns, gene names, and control labels `schema_card` has never seen, live on stage) and it mutates the dataset registry at runtime.

**Files:** Modify `server/app.py`, `datasets.py`.
- [ ] `POST /api/upload` (multipart, size cap e.g. 200MB) saves to a server-generated temp path, registers a session dataset id, returns its schema summary. Guard: reject non-`.h5ad`, enforce the cap before consuming the whole file, never trust the client filename for paths.
- [ ] Test: a small fixture `.h5ad` uploads and appears in `/api/datasets`; an oversize (monkeypatch the cap low) and a wrong-type file are rejected.
- [ ] Verify + commit.
```
