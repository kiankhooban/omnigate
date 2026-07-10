"""
OmniGate — Task C5: GET /api/audit, the full 3-arm leave-one-out self-audit
(Phase C: Predict & Audit).

This is the trust centerpiece: it serves the claim "Claude-picked neighbors
recover X% of held-out DE genes vs Y% by random selection." All three arms
(random_neighbors floor, claude_neighbors deployed pipeline, cosine_neighbors
oracle ceiling) plus shuffle_baseline and arm_difference_ci come straight out
of predict_core.leave_one_out -- this module never reimplements the audit
math, it only wires the precomputed claude_neighbors choices in.

Load-once contract (mirrors predict.py): at IMPORT, load atlas.json +
server/audit_claude.json (the artifact precompute_audit.py generates offline)
and compute the full audit ONCE via build_audit. No Anthropic client, no
network, no key -- the precomputed choices make this entirely key-free, same
discipline as predict.py's key-free startup AUDIT (claude_choices=None
there; here claude_choices is the real precomputed mapping).

Robustness: if audit_claude.json is absent, AUDIT is None and import never
crashes; GET /api/audit then returns an honest 503 instead of a fabricated
audit (app.py). The artifact IS committed, so this is defensive only.
"""

import json
import os

from predict import LOO_K
from predict_core import leave_one_out

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
ATLAS_PATH = os.path.join(SCRIPT_DIR, "atlas.json")
AUDIT_CLAUDE_PATH = os.path.join(SCRIPT_DIR, "audit_claude.json")


def _validate_claude_choices_complete(atlas_perts: list[dict], choices: dict) -> None:
    """C2 CARRY #1 (binding): predict_core.leave_one_out does
    `claude_choices.get(hid, [])`, which SILENTLY blends a zero neighbor set
    for any held-out id missing from `choices` -- a partial mapping would
    quietly corrupt the audit instead of failing loudly. Never rely on that
    default: this raises ValueError naming every held-out id whose mapping
    is missing, empty, contains the held-out's own id, has a duplicate, or
    contains an id outside the atlas, so an incomplete/invalid artifact is
    caught before it ever reaches leave_one_out."""
    atlas_ids = {p["id"] for p in atlas_perts}
    problems = []
    for p in atlas_perts:
        hid = p["id"]
        ids = choices.get(hid)
        if not ids:
            problems.append(f"{hid}: missing or empty neighbor list")
            continue
        if hid in ids:
            problems.append(f"{hid}: neighbor list contains itself")
            continue
        if len(set(ids)) != len(ids):
            problems.append(f"{hid}: duplicate neighbor ids")
            continue
        invalid = [nid for nid in ids if nid not in atlas_ids]
        if invalid:
            problems.append(f"{hid}: neighbor id(s) not in atlas: {invalid}")
    if problems:
        raise ValueError(
            "incomplete/invalid claude_choices for the self-audit: " + "; ".join(problems)
        )


def build_audit(atlas: dict, choices: dict, k: int = LOO_K) -> dict:
    """Pure, injectable builder: validates `choices` is a COMPLETE mapping
    for `atlas` (see _validate_claude_choices_complete), then computes the
    full 3-arm audit via predict_core.leave_one_out. Tests pass a synthetic
    atlas + synthetic choices -- no file, no key. Raises ValueError on any
    incomplete/invalid choices rather than silently degrading the audit."""
    perturbations = atlas["perturbations"]
    _validate_claude_choices_complete(perturbations, choices)
    return leave_one_out(perturbations, k=k, claude_choices=choices)


def _load_json(path: str) -> dict | None:
    if not os.path.exists(path):
        return None
    with open(path) as f:
        return json.load(f)


def _load_once() -> dict | None:
    """Loaded ONCE at import: real atlas.json + the committed
    audit_claude.json. Returns None (never raises) if audit_claude.json is
    absent, so importing this module is always safe even before the
    precompute has been run once."""
    atlas = _load_json(ATLAS_PATH)
    audit_claude = _load_json(AUDIT_CLAUDE_PATH)
    if atlas is None or audit_claude is None:
        return None
    return build_audit(atlas, audit_claude["choices"], k=audit_claude.get("k", LOO_K))


AUDIT = _load_once()
