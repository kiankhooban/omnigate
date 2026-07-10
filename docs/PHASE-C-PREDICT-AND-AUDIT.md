# OmniGate Phase C — Predict & Audit

> **Do this AFTER the core (PLAN.md Tasks 1-14) ships and is verified.** This phase folds the strongest idea from the sibling "Cell Sandbox" project into OmniGate: prospective perturbation prediction that is **computed and self-audited**, not generated. Execute with superpowers:subagent-driven-development, same as PLAN.md.

**Goal:** OmniGate answers "what happens if I perturb X — and how much should I trust that?" by computing over a reference perturbation atlas and proving its own accuracy on held-out real perturbations.

**Why this belongs in OmniGate (not a separate app):** predicting-by-computing-over-an-atlas + a leave-one-out audit is exactly "code that runs on real data." It inherits OmniGate's compute-not-generate moat and kills the "it's a Claude wrapper" and "it just memorized public data" critiques. Standalone prediction could never honestly claim this; a computed, audited prediction can.

## The defensible thesis (protect this)
- **Prediction is computed, not generated.** The predicted signature is a distance-weighted blend of REAL measured neighbor signatures from the atlas. Claude does biological analogy + interpretation + the decision; it does not invent the numbers.
- **It audits itself.** Leave-one-out over the atlas: predict each held-out perturbation from the rest, compare to its true measured DE, report accuracy vs a random baseline. This is a computed metric, live, honest.
- **Calibrated trust.** Confidence is tied to neighbor agreement + the audit's accuracy in that neighborhood, not to model tone. Far-from-atlas queries get honest low confidence.

## Global Constraints (in addition to PLAN.md's)
- The predicted DE vector and the audit metrics are COMPUTED (deterministic, testable without a key). Claude is used only for: (a) selecting/justifying which atlas perturbations are analogous to a novel query, and (b) mechanism/novelty/worth-testing prose. Both are mockable in tests.
- **Cross-dataset honesty:** the atlas mixes cell lines (THP-1 immune KOs, K562 UPR KOs, A549 drugs). Signature comparison across cell lines is imperfect. Tag each perturbation with its biology domain and cell line; prefer within-domain neighbors; SURFACE the caveat in the UI and the audit (report accuracy within-domain vs cross-domain).
- Real data only. Predicted content is always badged PREDICTED and names its analogs + the audit number. Never present a computed prediction as a measurement.
- Reuse, don't rebuild, the sibling design assets (see "Asset reuse" below).

## AMENDMENT 2026-07-09 (BINDING — supersedes conflicting text below)
The adamson integrity gate was RUN against the real local files and adamson is DROPPED from the atlas. Verified findings (owner-approved decision, do not relitigate):
- In `AdamsonWeissman2016_GSM2406675_10X001.h5ad`, `obs.perturbation=='*'` is only **6 cells** and is the Weissman-lab multiplet / ambiguous-guide QC-fail token (`!= '*'` is the standard *remove-multiplets* filter), NOT the non-targeting control. `obs.nperts` is `2` for 5,752 / 5,768 cells; `nperts==1` is only **6 cells**, so the spec's "filter `nperts==1`" is impossible. No `control`/`ntc` column exists. The only control candidate (`'62(mod)_pBA581'`) is inference, not sourced. Sourced research + direct file inspection, 2026-07-09.
- Per the gate ("if unverifiable, do NOT ship adamson"), **adamson is EXCLUDED from the prediction atlas.** It remains a normal queryable analysis dataset in `datasets.py` (unchanged). This affects Phase C's atlas ONLY.
- **The atlas = papalexi + sciplex only: ~13 perturbations, ALL with verified controls.** LOO audit runs at **n~13** (not 21); report a bootstrap CI / permutation p on the arm difference (wider CI at n~13 is expected and honest). `claude_neighbors` precompute = ~13 API calls (not 21). Everywhere the text below says "~21" or "3 datasets", read "~13" and "2 datasets".
- "We include only perturbations with source-verified controls" is a STRENGTH to state in the audit panel, not a gap to hide.

## Method (what the code computes)

### The atlas (AMENDED: 2 datasets, ~13 perturbations, verified controls only)
Real perturbations from the FULL h5ad files (NOT the subsets — the subsets only have the 6 originally-chosen perturbations):
- `PapalexiSatija2021_eccite_arrayed_RNA.h5ad` — THP-1 immune KOs. Control = `obs.perturbation=='control'` (2,009 cells; guide_ids NTg5/NTg7). Usable KOs (QC: enough cells for a stable signature): ETV7, IRF1, ATF2, IRF7, MARCH8, IFNGR1, STAT2, CAV1, PDL1 = **9 KOs**. DROP `IFNGR2` (only 4 cells). Domain=interferon, cell_line=THP-1.
- `SrivatsanTrapnell2020_sciplex2.h5ad` (present at `~/Desktop/cell-sandbox/data/raw/`) — A549 drugs. `obs.perturbation`: BMS, Dex, Nutlin, SAHA, control (529 cells). `obs.dose_value` has 8 values {0,0.1,0.5,1,5,10,50,100}; control is `perturbation=='control'` (and `dose_value==0` is vehicle). Pick one representative (high) dose per drug for its signature, or aggregate across dose; keep dose as a tag. **4 drugs**. Domain=drug, cell_line=A549.
- `AdamsonWeissman2016...h5ad` — **EXCLUDED from the atlas** (see amendment above). Do not build atlas entries from it.
- Shared gene space (AMENDED): intersection across the **two** included datasets (papalexi ∩ sciplex), minus `RPL*`/`RPS*`/`MT-`. Recompute the exact count in C1 (the old 13,931 was across three files); assert it is non-empty and symbol-namespaced. papalexi is symbol-namespaced (16,826 genes), sciplex is symbol-namespaced (58,347 genes).

NOTE: the full files are the large `*.h5ad` in `~/Desktop/cell-sandbox/data/raw/` (already downloaded there). Copy the TWO included full files (papalexi, sciplex) into OmniGate `data/raw/` (they are gitignored). The atlas builder reads them. (adamson full file: not copied, excluded per amendment.)

Each atlas entry: `{id, label, type (gene_ko|drug), domain (interferon|drug), cell_line, targets[], n_cells, signature (log2FC over the SHARED gene space), top_up[], top_down[]}`.
Shared gene space = intersection of measured genes across the TWO included datasets, minus RPL/RPS/MT- (same QC as `build_perturbations.py` in the sibling repo). Compute DE with `sc.tl.rank_genes_groups` (Wilcoxon, perturbed vs that dataset's `control` group), same as the sibling pipeline.

### Prediction (deployment, novel query)
1. Claude maps the query (e.g. "knock out JAK1") to structured targets + type, and proposes the k (=3-5) most analogous atlas perturbations WITH reasons (this is the one generative step; it is biological analogy, which Claude is good at).
2. Computed blend: predicted signature = distance/agreement-weighted mean of those neighbors' REAL signatures. Predicted top up/down genes come from the blend.
3. Calibrated confidence = f(neighbor agreement/coherence, within-domain vs cross-domain, and the audit accuracy for that domain). Explicit "low confidence / no close analog" when neighbors disagree or are cross-domain only.
4. Claude decision layer: mechanism (2-4 sentences grounded in the neighbors), novelty, worth-testing verdict.

### Self-audit (the trust centerpiece, fully computed)
Leave-one-out over the atlas: for each perturbation, hold it out, select its k nearest neighbors AMONG THE REST, blend, and compare the predicted signature to the held-out true signature via: top-N gene-set Jaccard + directional agreement (fraction of predicted up/down genes with correct sign). Report the per-perturbation scores, the mean, within-domain vs cross-domain breakdown.

**Three arms over the same held-out perturbations, same `blend` and `overlap` (handover directive item 4).** The original single-arm design (cosine neighbors) measured only whether the OVERLAP METRIC is nontrivial, never whether Claude picking the neighbors beats chance. But neighbor selection IS the deployed product, so measure it:
- **`random_neighbors`**: k drawn uniformly from the rest. The floor for neighbor selection.
- **`claude_neighbors`**: BLIND. Claude sees only the held-out perturbation's identity, never its signature, and picks k from the rest. This is the DEPLOYED pipeline, and the arm the demo claim depends on.
- **`cosine_neighbors`**: the existing arm. It uses the held-out signature, so it is an ORACLE CEILING (label it so in the UI, not as performance).
Keep the shuffle-gene-labels baseline too; it answers a different, still-useful question (is the overlap metric nontrivial). Deployment neighbor-selection matches the `claude_neighbors` arm, so the audit now bounds the ACTUAL pipeline, not just the blend.

Two operational notes: (1) `claude_neighbors` needs ~13 API calls (atlas amended to papalexi+sciplex), so precompute it once into a committed JSON artifact (C5's `GET /api/audit` is precomputed at startup and cannot make API calls per boot). (2) With n ~ 13 (atlas amended), report a bootstrap confidence interval or a permutation p-value on the DIFFERENCE BETWEEN ARMS. Do not claim significance from a bare point estimate.

## Asset reuse (from the paused sibling project `~/Desktop/cell-sandbox`)
Lift and restyle these into OmniGate's `web/` (they already match the navy/powder design family):
- `src/components/TruthPanel.tsx` -> the PREDICTION CARD (name, VERIFIED/PREDICTED + confidence chips, worth-testing headline, mechanism, analogs, provenance).
- `src/components/DeGeneList.tsx` -> the diverging DE chart (up warm / down cool).
- `src/components/CellCloud.tsx` + `HeroStage.tsx` -> optional cell-cloud renderer for a predicted shift (badged PREDICTED). Only if time; the card + DE chart + audit are the priority.
Read them for structure; restyle to OmniGate's `docs/DESIGN.md`. Do not import cross-repo at build time; copy the files in.

## Tasks

### Task C1: Atlas builder (AMENDED: papalexi + sciplex only, adamson excluded)
**Files:** `server/atlas_build.py`, output `server/atlas.json` (or `.npz` + `.json` meta); `server/tests/test_atlas.py`.
- [ ] Copy the TWO FULL h5ad files (`PapalexiSatija2021_eccite_arrayed_RNA.h5ad`, `SrivatsanTrapnell2020_sciplex2.h5ad`) from `~/Desktop/cell-sandbox/data/raw/` into `data/raw/` (gitignored). Do NOT copy or read the adamson file for the atlas.
- [ ] For each of the ~13 perturbations (papalexi: 9 KOs vs `control`, dropping IFNGR2; sciplex: 4 drugs vs `control`): pull perturbed + that dataset's `perturbation=='control'` group, normalize (total-count + log1p), `rank_genes_groups` (Wilcoxon), take log2FC over the shared gene space, record top up/down (QC-filtered). Tag domain (interferon | drug) + cell_line (THP-1 | A549).
- [ ] Write the atlas artifact (perturbation entries + the shared gene list). Each entry: `{id, label, type (gene_ko|drug), domain, cell_line, targets[], n_cells, signature (log2FC over shared genes), top_up[], top_down[]}`.
- [ ] Test: atlas has >= 12 perturbations; both domains present; shared gene space non-empty; every entry has a signature vector of the right length and non-empty top_up/top_down; adamson/UPR is ABSENT.
- [ ] Verify + commit.

### Task C2: Computed self-audit (leave-one-out) — pure, TDD
**Files:** `server/predict_core.py` (pure functions), `server/tests/test_predict_core.py`.
- [ ] `cosine_neighbors(sig, atlas, k, exclude_id)`, `random_neighbors(atlas, k, exclude_id, seed)`, `blend(neighbors) -> predicted_sig`, `overlap(pred, true, n) -> {jaccard, directional}` — pure, deterministic.
- [ ] `leave_one_out(atlas, k, claude_choices=None) -> {arms: {random_neighbors, claude_neighbors, cosine_neighbors}, shuffle_baseline, n, arm_difference_ci}`. Each arm reports per_perturbation, mean, within_domain, cross_domain over the SAME held-out set and the SAME `blend`/`overlap`. `cosine_neighbors` is the oracle ceiling. `claude_neighbors` uses an INJECTED `claude_choices` mapping (held-out id -> chosen neighbor ids) so the pure function stays key-free and testable; the real mapping is precomputed in C3/C5. Report a bootstrap CI or permutation p-value on the difference between arms (n ~ 21).
- [ ] TDD: a synthetic mini-atlas where two perturbations are near-identical yields high overlap; `random_neighbors` mean < `cosine_neighbors` mean; a `claude_choices` that picks the near-identical neighbor beats `random_neighbors`; the shuffle-gene-labels baseline is lowest; directional agreement computed correctly on hand-checked vectors; the arm-difference CI is computed deterministically under a fixed seed.
- [ ] Verify (no key needed) + commit.

### Task C3: Prediction endpoint (computed blend + Claude analogy/decision)
**Files:** `server/predict.py`, `server/app.py` (`POST /api/predict`), `server/tests/test_predict.py`.
- [ ] `predict(client, query)`: Claude interprets query -> targets/type + proposes k analog atlas ids with reasons (mockable); computed blend of those analogs' real signatures -> predicted top up/down; calibrated confidence from neighbor agreement + domain + the C2 audit; Claude mechanism/novelty/worth-testing. Returns a schema like the sibling's prediction schema (status, confidence+reason, de_genes[predicted], analogs[], mechanism, novelty, worth_testing, provenance) PLUS `audit` (the LOO summary) and `analog_similarity`.
- [ ] `POST /api/predict {query}` returns it. Honest failure: if Claude's analogs are all cross-domain/low-agreement, status stays predicted with low confidence and says why.
- [ ] Tests with a FAKE client (no key): analog selection mocked; assert the blend is the deterministic weighted mean; assert low-confidence path when neighbors disagree.
- [ ] Verify + commit.

### Task C4: Frontend Predict mode + prediction card
**Files:** `web/src/components/PredictScreen.tsx`, copied+restyled `PredictionCard.tsx`, `DeGeneChart.tsx`; store + route.
- [ ] A "Predict" entry alongside the Ask flow: query input (reuse the marker-hero pattern), on submit call `/api/predict`, render the prediction card (name, PREDICTED + confidence chips, worth-testing headline, mechanism), the diverging predicted-DE chart, the analogs used (with similarity), and provenance. Everything badged PREDICTED with the analogs named.
- [ ] Verify: a novel query (e.g. "knock out JAK1") renders a full, honest, legible prediction card in the OmniGate look. Commit.

### Task C5: The self-audit panel (trust centerpiece)
**Files:** `web/src/components/AuditPanel.tsx`; `GET /api/audit` (returns the C2 LOO summary, precomputed at startup).
- [ ] A panel that shows the THREE arms on the same N ~ 13 held-out real perturbations: `claude_neighbors` (the deployed pipeline) vs `random_neighbors` (the floor) vs `cosine_neighbors` (labeled ORACLE CEILING, not performance), plus within-domain vs cross-domain and a small per-perturbation distribution. Lead with the honest claim: "Claude-picked neighbors recover X% of top DE genes on held-out perturbations, vs Y% by random selection" with the arm-difference CI/p. The `claude_neighbors` arm is precomputed into a committed JSON artifact (the ~21 API calls cannot run per boot); `GET /api/audit` serves it. This claude-vs-random gap is the claim no chatbot can make; make it prominent and honest.
- [ ] Verify: the audit numbers render and match the backend; the caveat (cross-dataset, small atlas n ~ 21, extensible to full scPerturb) and the oracle-ceiling labeling are stated. Commit.

## Demo beat this enables
"What happens if I knock out JAK1?" -> predicted interferon-down signature blended from the real IRF1/STAT2/IFNGR1 measurements, high confidence (dense interferon neighborhood), worth-testing verdict -> then the self-audit: "on ~13 held-out real perturbations, Claude-picked neighbors recover X% of top DE genes vs Y% by random selection" (with an oracle-ceiling arm shown for context). Computed, honest, and impossible for a plain chatbot to claim.

## Explicitly out of scope for Phase C
- A learned model (GEARS/scGPT-style). The k-NN blend is deliberately simple, transparent, and honestly modest; that is the point.
- Expanding beyond the ~13 verified-control perturbations (note the method extends to full scPerturb; don't build it now). Do NOT download Replogle 2022 or scale the atlas; report a confidence interval on the arm-difference at n ~ 21 instead.
