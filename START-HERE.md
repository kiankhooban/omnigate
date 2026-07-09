# OmniGate — START HERE (read this first, every session)

You are the build session for **OmniGate**, a Build-track project for the "Built with Claude: Life Sciences" hackathon (Anthropic x Gladstone). Owner: Kian Khooban, who acts as orchestrator/reviewer. You supply the domain expertise and code.

## What OmniGate is (in one line)
A web app where a plain-English biology question becomes real, executed Scanpy analysis: Claude writes the code, it runs in a sandbox on a real single-cell dataset, and you get the actual plot + numbers + a plain-English interpretation, with the code shown and a self-debug loop. Compute, not generate.

## Read these before doing anything
1. `docs/SPEC.md` — product, architecture, the defensible core (compute-not-generate), datasets, honesty guardrails, the 90-second demo.
2. `docs/DESIGN.md` — the visual system (IWC navy/powder editorial serif base + Kinetic marker-hero personality).
3. `docs/PLAN.md` — the task-by-task implementation plan. Execute it with **superpowers:subagent-driven-development**, starting at Task 1.
4. `reference/omnigate_prototype.py` — the ALREADY-PROVEN engine. Read it; port and harden it. Do not rewrite the code-gen/execute/debug logic from scratch.

## The proof this works (already done)
The prototype was run against real data and: wrote correct Scanpy for two questions first try (ISG scoring; PCA->Leiden->enrichment), recovered from a genuine SyntaxError via the debug loop, and failed honestly on an unanswerable question (no fabricated plot). Your job is to turn that CLI into the product in SPEC/PLAN.

## Setup
```bash
# backend (Python via uv)
cd server && uv sync          # after Task 1 creates pyproject.toml
# the datasets are already in data/raw/ (papalexi, sciplex2, adamson subsets)

# frontend (after Task 8)
cd web && npm install && npm run dev
```

## API key — CRITICAL SECURITY
- The app needs `ANTHROPIC_API_KEY`. It must live ONLY in `omnigate/.env` (already gitignored).
- **Never print, log, echo, or commit the key.** Do not paste it into any file except `.env`. Do not copy it into docs, tests, or code.
- **Ask the owner to create `.env`** with `ANTHROPIC_API_KEY=...` (or to run `printf 'ANTHROPIC_API_KEY=%s\n' "sk-..." > .env` themselves). You should not handle the raw key.
- All automated tests must pass with NO key by mocking the Anthropic client (see PLAN Global Constraints). Only manual/live checks use the real key.
- Credits are unlimited for this project; use `claude-opus-4-8` for code-gen (correctness first), `claude-sonnet-5` for interpretation.

## The one hard part: the sandbox
You execute model-written Python. Harden it: AST import allowlist + separate subprocess + `resource` rlimits + wall-clock timeout + matplotlib Agg (PLAN Task 2-3, SPEC 5.2). It is demo-grade, not production isolation — say so in the UI. Be honest about this to judges; it is a strength (transparency), not something to hide.

## Guardrails (do not lose these)
- Compute, not generate. The result is code that ran on real data; the code is always shown.
- Real data only. Honest failure when the dataset can't answer — never fabricate a plot.
- No em dashes. Follow DESIGN.md. Reduced-motion required. Commit per task.

## Do NOT touch
`~/Desktop/cell-sandbox` — a sibling hackathon project under separate active development in another session. OmniGate is fully standalone here in `~/Desktop/omnigate`.
