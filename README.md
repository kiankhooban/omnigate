# OmniGate

![OmniGate](docs/screenshots/thumbnail.png)

**Ask real single-cell data a question in plain English. OmniGate writes the analysis, runs it on the actual data, and shows you the figure, the numbers, and the code it ran. Then it predicts perturbations nobody has measured, and grades its own reliability instead of asking you to take its word for it.**

OmniGate has two modes:

- **Analyze** turns a plain-English question into real Python, executes it against a real single-cell dataset in a sandbox, and returns a computed figure, computed statistics, and a short interpretation. No canned answers: the chart and every number come from code that actually ran.
- **Predict** estimates the effect of a perturbation (a gene knockout or a drug) that was never measured, by blending the real expression signatures of the closest perturbations that *were* measured. It then shows a leave-one-out self-audit so you can see how far to trust it.

The rule the whole project is built on: **every number shown is computed from real data.** The model chooses what to compute and which analogs to reason from; it never invents a measurement.

---

## Screenshots

**Analyze** and **Predict** share one design language: a soft periwinkle-to-navy gradient that reacts to the cursor, an editorial serif, and frosted panels.

| Analyze | Predict |
|---|---|
| ![Analyze front door](docs/screenshots/analyze-front.png) | ![Predict front door](docs/screenshots/predict-front.png) |

A finished analysis. The question became real Python, the code ran on the actual dataset, and the chart, the statistics, and the interpretation all come from that run.

![Analyze result with figure, stats, interpretation, and generated code](docs/screenshots/analyze-result.png)

---

## Why it is different

Most LLM data tools generate a plausible-looking answer and hope you do not check. OmniGate does the opposite:

1. **It runs real code on real data.** Analyze streams the Python it writes, executes it in an isolated subprocess against the actual `.h5ad` file, and renders whatever that code produced. If the code cannot answer the question, it says so instead of guessing.
2. **It predicts the unmeasured, honestly.** Predict never fabricates a signature. It blends measured signatures from biologically related perturbations and reports low confidence when it has no good analog.
3. **It audits itself.** A leave-one-out benchmark over held-out real perturbations measures how well the method recovers the true differential-expression genes, compared against a random-selection floor and an oracle ceiling. The number is shown to the user, good or bad.

---

## How it works

### Analyze pipeline

```mermaid
flowchart LR
    A[Question + dataset] --> B[Claude writes Python<br/>streamed token by token]
    B --> C[AST allowlist<br/>validates the code]
    C --> D[Run in sandboxed subprocess<br/>on the real .h5ad]
    D -->|success| E[Capture result dict<br/>+ matplotlib figure]
    D -->|error| F[Retry loop]
    F --> B
    E --> G[Claude writes a short<br/>interpretation of the numbers]
    G --> H[Stream to UI:<br/>figure, stats, interpretation, code]
    E -->|uncomputable| I[Honest failure:<br/>this dataset cannot answer that]
```

The backend streams Server-Sent Events (`code_delta`, `code_done`, `run_start`, `result`, `figure`, `interpretation`, `done`) so the UI shows the code being written and run live.

### Predict pipeline

```mermaid
flowchart LR
    A[Perturbation query<br/>e.g. knock out JAK1] --> B[Claude picks 3-5 biological analogs<br/>from the atlas, blind to their signatures]
    B --> C[Validate analog ids<br/>against the atlas]
    C --> D[Blend the analogs' REAL measured<br/>signatures, distance-weighted + clipped]
    D --> E[Compute top DE genes<br/>and a confidence score]
    E --> F[Claude writes mechanism / novelty /<br/>worth-testing prose from the analogs]
    F --> G[Return prediction + analogs + confidence]
    C -->|no valid analog| H[Honest low-confidence result,<br/>no fabricated signature]
    G --> I[Self-audit panel:<br/>leave-one-out over held-out<br/>real perturbations]
```

Confidence is computed from three signals: how much the chosen analogs agree with each other (coherence), whether they share a biological domain, and how well the atlas has historically predicted that domain in the leave-one-out audit. It is deliberately conservative: on noisy single-cell signatures it reports "medium" far more often than "high," because claiming high confidence would usually be overclaiming.

---

## Data and attribution

OmniGate runs on three real published single-cell perturbation datasets, accessed through **[scPerturb](http://projects.sanderlab.org/scperturb/)**, a harmonized collection of single-cell perturbation data.

> Peidli, S., Green, T.D., Shen, C., et al. **scPerturb: harmonized single-cell perturbation data.** *Nature Methods* 21, 531–540 (2024). scPerturb is maintained by the **Theis Lab (Helmholtz Munich)** and collaborators.

| Dataset | What it is | Cells / cell line | Source |
|---|---|---|---|
| **Papalexi** | CRISPR knockout screen, 9 interferon-pathway KOs + control | THP-1 monocytes | Papalexi et al., *Nature Genetics* 2021, **Satija Lab, New York Genome Center** |
| **sci-Plex2** | Drug screen (Dexamethasone, Nutlin, SAHA, BMS-345541) across a dose ladder | A549 lung adenocarcinoma | Srivatsan et al., *Science* 2020, **Trapnell Lab, University of Washington** |
| **Adamson** | Perturb-seq CRISPRi screen of the unfolded protein response (CHOP/DDIT3) | K562 | Adamson et al., *Cell* 2016, **Weissman Lab** |

Full citations:

- **Papalexi E, Mimitou EP, Butler AW, et al.** Characterizing the molecular regulation of inhibitory immune checkpoints with multimodal single-cell screens. *Nature Genetics* 53, 322–331 (2021).
- **Srivatsan SR, McFaline-Figueroa JL, Ramani V, et al.** Massively multiplex chemical transcriptomics at single-cell resolution. *Science* 367, 45–51 (2020).
- **Adamson B, Norman TM, Jost M, et al.** A Multiplexed Single-Cell CRISPR Screening Platform Enables Systematic Dissection of the Unfolded Protein Response. *Cell* 167, 1867–1882 (2016).

Notes on scope and licensing:

- **Analyze** uses all three datasets. **Predict** reasons over a fixed atlas of 13 measured perturbations built from Papalexi and sci-Plex2 only; Adamson is excluded from the atlas because its control could not be verified.
- The raw `.h5ad` data files are **not** included in this repository (they are git-ignored). Download them from scPerturb to run locally. Only a small derived artifact (`server/atlas.json`, containing differential-expression signatures) is committed.
- Each dataset is subject to the license of its original publication and of the scPerturb collection. Please cite the papers above and scPerturb if you use the data.

---

## Tech stack

- **Frontend:** React 18, Vite, TypeScript, Tailwind CSS, Zustand. Self-hosted fonts, a cursor-reactive gradient background, and native View Transitions for the mode crossfade.
- **Backend:** FastAPI (Python), the Anthropic SDK for code generation and reasoning, scanpy / anndata / numpy / pandas for the single-cell analysis.
- **Execution safety:** generated code passes an AST allowlist, then runs in a separate subprocess with a reduced `__builtins__`, a guarded importer, POSIX resource limits, a wall-clock timeout, and a scrubbed environment (no secrets reach the child process).

---

## Run it locally

You need Python (via [uv](https://github.com/astral-sh/uv)), Node, and an Anthropic API key.

```bash
# 1. API key (server-side only, never committed)
echo "ANTHROPIC_API_KEY=sk-ant-..." > .env
chmod 600 .env

# 2. Backend (FastAPI, port 8000)
cd server && uv sync && uv run uvicorn app:app --port 8000

# 3. Frontend (Vite, port 5173), in a second terminal
cd web && npm install && npm run dev
```

Open http://localhost:5173. The datasets are expected at `data/raw/*.h5ad` (see Data and attribution above).

The API key stays on the server. It is read from `.env`, never logged, never sent to the browser, and scrubbed from the sandbox before any generated code runs.

---

## Safety and limitations (read before you deploy this publicly)

This is a demo. It is honest about what it is:

- **The code sandbox is demo-grade, not production.** It raises the bar against buggy or mildly adversarial generated code, but a subprocess still shares the host kernel. Do not expose Analyze to untrusted users without real isolation (a gVisor / Firecracker / Vercel-Sandbox style container).
- **Confidence is intentionally conservative.** Single-cell signatures are noisy, so "high" confidence is rare by design.
- **The atlas is small (13 perturbations).** The method extends to the full scPerturb corpus but is deliberately not scaled here.
- **Font license:** the bundled ITC Garamond Light Narrow is a commercial typeface. Before making this repository public, replace it with an open font (for example EB Garamond, SIL OFL) or confirm you have redistribution rights.

---

## License

Source code: [MIT](./LICENSE). Datasets and fonts retain their own licenses (see above).
