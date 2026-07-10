"""
OmniGate — Task C5 precompute: the claude_neighbors arm of the leave-one-out
self-audit (Phase C: Predict & Audit).

A one-shot build script (like atlas_build.py): run ONCE by a human/agent
with a real Anthropic key, NOT imported by the app and NOT run per boot (it
makes ~13 real API calls, one per atlas perturbation). For each perturbation
held out, asks Claude to pick up to LOO_K neighbors from the REST of the
atlas via predict._select_analogs -- the EXACT same blind, signature-free
analog selection /api/predict uses in production -- so the audited
claude_neighbors arm is byte-identical to what deployment actually does.
The query given to Claude is built ONLY from the held-out's identity
(label/targets/type/domain/cell_line), NEVER its signature/top_up/top_down,
so the pick is blind exactly like a real user query. The ONLY generative
step is that neighbor-id selection; every audit NUMBER is computed later by
predict_core.leave_one_out from real measured signatures, never by Claude.

COMPLETENESS (C2 CARRY #1, binding): predict_core.leave_one_out's
claude_choices.get(hid, []) silently blends a zero neighbor set for any
missing id. Reuses audit_api._validate_claude_choices_complete so this
precompute enforces the IDENTICAL completeness rule the /api/audit endpoint
enforces: any held-out id without >=1 valid neighbor after one retry aborts
the whole run and writes NOTHING to disk -- a partial artifact is a silent-
audit bug, worse than no artifact.

KEY HYGIENE (binding): never print, log, or write os.environ, the key, or
the client config. The only output is one progress line per perturbation of
the shape "<held_out_id> -> [<neighbor_id>, ...]" (ids only, no key, no
prompt text) plus the final write confirmation.

Usage (from server/): uv run python precompute_audit.py
"""

import json
import os
import sys

from anthropic import Anthropic

import engine
from audit_api import _validate_claude_choices_complete
from predict import LOO_K, _select_analogs

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
ATLAS_PATH = os.path.join(SCRIPT_DIR, "atlas.json")
OUT_PATH = os.path.join(SCRIPT_DIR, "audit_claude.json")

MAX_ATTEMPTS = 2  # one try + one retry if zero valid neighbors come back


def _blind_query(p: dict) -> str:
    """A natural-language query built ONLY from p's identity fields (label,
    targets, type, domain, cell_line) -- never its signature/top_up/
    top_down -- so Claude's pick is blind, exactly like a real /api/predict
    query from a researcher who has not seen the atlas's measured data."""
    if p["type"] == "drug":
        return (
            f"What happens to single-cell gene expression when you treat "
            f"{p['cell_line']} cells with {p['label']}?"
        )
    return (
        f"What happens to single-cell gene expression when you knock out "
        f"{', '.join(p['targets'])} in {p['cell_line']} cells?"
    )


def _valid_neighbor_ids(analogs, rest_ids: set) -> list[str]:
    """Up to LOO_K ids from `analogs` (Claude's raw {id, reason} list),
    validated against rest_ids, deduped, in the order Claude returned
    them."""
    picked: list[str] = []
    for a in analogs:
        if not isinstance(a, dict):
            continue
        aid = a.get("id")
        if aid in rest_ids and aid not in picked:
            picked.append(aid)
        if len(picked) >= LOO_K:
            break
    return picked


def _pick_neighbors(client, held: dict, rest: list[dict]) -> list[str]:
    """Claude picks up to LOO_K neighbors for `held`, blind, from `rest`
    (the atlas minus `held`). Retries once (MAX_ATTEMPTS) if zero valid ids
    come back on the first try."""
    rest_ids = {p["id"] for p in rest}
    query = _blind_query(held)
    picked: list[str] = []
    for _attempt in range(MAX_ATTEMPTS):
        try:
            selection = _select_analogs(client, query, rest)
        except ValueError:
            selection = {}
        picked = _valid_neighbor_ids(selection.get("analogs") or [], rest_ids)
        if picked:
            break
    print(f"{held['id']} -> {picked}")
    return picked


def build_choices(client, atlas_perts: list[dict]) -> dict:
    choices = {}
    for p in atlas_perts:
        rest = [q for q in atlas_perts if q["id"] != p["id"]]
        choices[p["id"]] = _pick_neighbors(client, p, rest)
    return choices


def main() -> int:
    try:
        key = engine.load_key()
    except SystemExit as exc:
        print(str(exc), file=sys.stderr)
        return 1

    with open(ATLAS_PATH) as f:
        atlas = json.load(f)
    perturbations = atlas["perturbations"]

    client = Anthropic(api_key=key)
    choices = build_choices(client, perturbations)

    # COMPLETENESS (binding): abort and write NOTHING on any incomplete or
    # invalid mapping -- same rule GET /api/audit enforces (audit_api.py).
    _validate_claude_choices_complete(perturbations, choices)

    artifact = {
        "k": LOO_K,
        "choices": choices,
        "meta": {
            "model": engine.INTERPRET_MODEL,
            "n_perturbations": len(perturbations),
            "note": (
                "Blind claude_neighbors arm for the leave-one-out self-audit: "
                "Claude picked each held-out perturbation's neighbors from the "
                "rest of the atlas WITHOUT seeing any signature. Precomputed "
                "once (deployment cannot make API calls per boot)."
            ),
        },
    }
    with open(OUT_PATH, "w") as f:
        json.dump(artifact, f, indent=2)
    print(f"Wrote {len(choices)} held-out mappings to {OUT_PATH}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
