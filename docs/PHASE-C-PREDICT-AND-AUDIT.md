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

## Method (what the code computes)

### The atlas
~22 real perturbations from the FULL h5ad files in `data/raw/` (NOT the subsets — the subsets only have the 6 originally-chosen perturbations):
- `PapalexiSatija2021_eccite_arrayed_RNA.h5ad` — 10 immune KOs (ETV7, IRF1, ATF2, IRF7, MARCH8, IFNGR1, STAT2, ...), THP-1.
- `AdamsonWeissman2016_GSM2406675_10X001.h5ad` — 8 UPR CRISPRi KDs (SPI1, EP300, SNAI1, ZNF326, BHLHE40, DDIT3, ...), K562.
- `SrivatsanTrapnell2020_sciplex2.h5ad` — 4 drugs (Dex, Nutlin, SAHA, BMS), A549 (pick one representative dose each, or keep dose as a tag).

NOTE: the full files are the large `*.h5ad` in `~/Desktop/cell-sandbox/data/raw/` (already downloaded there). Copy the three full files into OmniGate `data/raw/` (they are gitignored). The atlas builder reads them.

Each atlas entry: `{id, label, type (gene_ko|drug), domain (interferon|upr|drug), cell_line, targets[], n_cells, signature (log2FC over the SHARED gene space), top_up[], top_down[]}`.
Shared gene space = intersection of measured genes across the three datasets, minus RPL/RPS/MT- (same QC as `build_perturbations.py` in the sibling repo). Compute DE with `sc.tl.rank_genes_groups` (Wilcoxon, perturbed vs that dataset's control), same as the sibling pipeline.

### Prediction (deployment, novel query)
1. Claude maps the query (e.g. "knock out JAK1") to structured targets + type, and proposes the k (=3-5) most analogous atlas perturbations WITH reasons (this is the one generative step; it is biological analogy, which Claude is good at).
2. Computed blend: predicted signature = distance/agreement-weighted mean of those neighbors' REAL signatures. Predicted top up/down genes come from the blend.
3. Calibrated confidence = f(neighbor agreement/coherence, within-domain vs cross-domain, and the audit accuracy for that domain). Explicit "low confidence / no close analog" when neighbors disagree or are cross-domain only.
4. Claude decision layer: mechanism (2-4 sentences grounded in the neighbors), novelty, worth-testing verdict.

### Self-audit (the trust centerpiece, fully computed)
Leave-one-out over the atlas: for each perturbation, hold it out, select its k nearest neighbors AMONG THE REST **by signature cosine similarity** (computed), blend, and compare the predicted signature to the held-out true signature via: top-N gene-set Jaccard + directional agreement (fraction of predicted up/down genes with correct sign). Report the per-perturbation scores, the mean, within-domain vs cross-domain breakdown, and a random-baseline comparison (shuffle gene labels). This validates the blending method on real held-out data. Deployment neighbor-selection differs (Claude picks analogs, since a novel query has no signature) — state this honestly; the audit bounds how good the blend is WHEN neighbors are well-chosen.

## Asset reuse (from the paused sibling project `~/Desktop/cell-sandbox`)
Lift and restyle these into OmniGate's `web/` (they already match the navy/powder design family):
- `src/components/TruthPanel.tsx` -> the PREDICTION CARD (name, VERIFIED/PREDICTED + confidence chips, worth-testing headline, mechanism, analogs, provenance).
- `src/components/DeGeneList.tsx` -> the diverging DE chart (up warm / down cool).
- `src/components/CellCloud.tsx` + `HeroStage.tsx` -> optional cell-cloud renderer for a predicted shift (badged PREDICTED). Only if time; the card + DE chart + audit are the priority.
Read them for structure; restyle to OmniGate's `docs/DESIGN.md`. Do not import cross-repo at build time; copy the files in.

## Tasks

### Task C1: Atlas builder
**Files:** `server/atlas_build.py`, output `server/atlas.json` (or `.npz` + `.json` meta); `server/tests/test_atlas.py`.
- [ ] Copy the three FULL h5ad files from `~/Desktop/cell-sandbox/data/raw/` into `data/raw/`.
- [ ] For each of the ~22 perturbations: pull perturbed + that dataset's control, normalize (total-count + log1p), `rank_genes_groups` (Wilcoxon), take log2FC over the shared gene space, record top up/down (QC-filtered). Tag domain + cell_line.
- [ ] Write the atlas artifact (perturbation entries + the shared gene list).
- [ ] Test: atlas has >= 20 perturbations; shared gene space non-empty; every entry has a signature vector of the right length and non-empty top_up/top_down; domains present.
- [ ] Verify + commit.

### Task C2: Computed self-audit (leave-one-out) — pure, TDD
**Files:** `server/predict_core.py` (pure functions), `server/tests/test_predict_core.py`.
- [ ] `cosine_neighbors(sig, atlas, k, exclude_id)`, `blend(neighbors) -> predicted_sig`, `overlap(pred, true, n) -> {jaccard, directional}` — pure, deterministic.
- [ ] `leave_one_out(atlas, k) -> {per_perturbation, mean, within_domain, cross_domain, random_baseline}`.
- [ ] TDD: a synthetic mini-atlas where two perturbations are near-identical yields high overlap; the random baseline is lower than the real mean; directional agreement computed correctly on hand-checked vectors.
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
- [ ] A panel that shows: "Measured accuracy on N held-out real perturbations" — the LOO mean overlap vs random baseline, within-domain vs cross-domain, and a small per-perturbation distribution. Plain-English one-liner ("recovers X% of top DE genes on held-out perturbations, vs Y% by chance"). This is the claim no chatbot can make; make it prominent and honest.
- [ ] Verify: the audit numbers render and match the backend; the caveat (cross-dataset, small atlas, extensible to full scPerturb) is stated. Commit.

## Demo beat this enables
"What happens if I knock out JAK1?" -> predicted interferon-down signature blended from the real IRF1/STAT2/IFNGR1 measurements, high confidence (dense interferon neighborhood), worth-testing verdict -> then the self-audit: "on 22 held-out real perturbations this method recovers X% of top DE genes vs Y% by chance." Computed, honest, and impossible for a plain chatbot to claim.

## Explicitly out of scope for Phase C
- A learned model (GEARS/scGPT-style). The k-NN blend is deliberately simple, transparent, and honestly modest; that is the point.
- Expanding beyond ~22 perturbations (note the method extends to full scPerturb; don't build it now).
