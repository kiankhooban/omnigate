"""
Tests for Task C5: audit_api.py (build_audit, the completeness guard) and
the GET /api/audit endpoint in app.py.

Key-free throughout: a small SYNTHETIC atlas + SYNTHETIC complete `choices`
stand in for the real atlas.json/audit_claude.json, exactly like
test_predict.py's mini-atlas. No API key, no network, no real artifact
required to run these tests.
"""

import sys
from pathlib import Path

import numpy as np
import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import audit_api
from audit_api import _validate_claude_choices_complete, build_audit


# --- synthetic atlas ---------------------------------------------------------


def _mini_atlas() -> dict:
    """4 perturbations, 6 genes, 2 domains. p1/p2 are near-identical (d1);
    p3/p4 are near-identical and roughly the sign-flip of p1/p2 (d2)."""
    shared_genes = [f"G{i}" for i in range(6)]
    perturbations = [
        {"id": "p1", "label": "p1", "type": "gene_ko", "domain": "d1", "cell_line": "X",
         "targets": ["p1"], "signature": [1.0, -1.0, 2.0, -2.0, 3.0, -3.0]},
        {"id": "p2", "label": "p2", "type": "gene_ko", "domain": "d1", "cell_line": "X",
         "targets": ["p2"], "signature": [1.1, -0.9, 2.1, -1.9, 2.9, -3.1]},
        {"id": "p3", "label": "p3", "type": "drug", "domain": "d2", "cell_line": "Y",
         "targets": ["p3"], "signature": [-1.0, 1.0, -2.0, 2.0, -3.0, 3.0]},
        {"id": "p4", "label": "p4", "type": "drug", "domain": "d2", "cell_line": "Y",
         "targets": ["p4"], "signature": [-0.9, 1.1, -1.9, 2.1, -2.9, 3.1]},
    ]
    return {"shared_genes": shared_genes, "perturbations": perturbations, "meta": {}}


def _complete_choices(atlas: dict) -> dict:
    ids = [p["id"] for p in atlas["perturbations"]]
    return {pid: [i for i in ids if i != pid][:2] for pid in ids}


# --- build_audit: shape + reuse of leave_one_out ------------------------------


def test_build_audit_returns_all_arms_and_shuffle_and_ci():
    atlas = _mini_atlas()
    choices = _complete_choices(atlas)

    audit = build_audit(atlas, choices, k=2)

    for arm in ("random_neighbors", "claude_neighbors", "cosine_neighbors", "shuffle_baseline"):
        assert arm in audit, f"missing arm {arm}"
        assert set(audit[arm].keys()) == {"per_perturbation", "mean", "within_domain", "cross_domain"}
    assert audit["n"] == 4
    assert "arm_difference_ci" in audit
    assert audit["arm_difference_ci"]["pair"] == "claude_minus_random"


def test_build_audit_claude_arm_reflects_injected_choices():
    """Swapping the injected choices from same-direction neighbors to
    opposite-direction neighbors must change the claude_neighbors arm's
    scored output -- proving the arm is computed FROM the injected mapping,
    not fabricated independently of it."""
    atlas = _mini_atlas()
    good_choices = {"p1": ["p2"], "p2": ["p1"], "p3": ["p4"], "p4": ["p3"]}
    bad_choices = {"p1": ["p3"], "p2": ["p4"], "p3": ["p1"], "p4": ["p2"]}

    good_audit = build_audit(atlas, good_choices, k=1)
    bad_audit = build_audit(atlas, bad_choices, k=1)

    good_p1 = next(r for r in good_audit["claude_neighbors"]["per_perturbation"] if r["id"] == "p1")
    bad_p1 = next(r for r in bad_audit["claude_neighbors"]["per_perturbation"] if r["id"] == "p1")

    assert good_p1["directional"] > bad_p1["directional"]


# --- completeness guard (C2 CARRY #1, binding) --------------------------------


def test_validate_claude_choices_complete_raises_on_missing_id():
    atlas = _mini_atlas()
    choices = _complete_choices(atlas)
    del choices["p3"]

    with pytest.raises(ValueError, match="p3"):
        _validate_claude_choices_complete(atlas["perturbations"], choices)


def test_validate_claude_choices_complete_raises_on_empty_list():
    atlas = _mini_atlas()
    choices = _complete_choices(atlas)
    choices["p3"] = []

    with pytest.raises(ValueError, match="p3"):
        _validate_claude_choices_complete(atlas["perturbations"], choices)


def test_validate_claude_choices_complete_raises_on_self_reference():
    atlas = _mini_atlas()
    choices = _complete_choices(atlas)
    choices["p3"] = ["p3"]

    with pytest.raises(ValueError, match="p3"):
        _validate_claude_choices_complete(atlas["perturbations"], choices)


def test_validate_claude_choices_complete_raises_on_invalid_id():
    atlas = _mini_atlas()
    choices = _complete_choices(atlas)
    choices["p3"] = ["not_a_real_id"]

    with pytest.raises(ValueError, match="p3"):
        _validate_claude_choices_complete(atlas["perturbations"], choices)


def test_validate_claude_choices_complete_passes_on_complete_mapping():
    atlas = _mini_atlas()
    choices = _complete_choices(atlas)
    _validate_claude_choices_complete(atlas["perturbations"], choices)  # must not raise


def test_build_audit_raises_on_incomplete_choices_never_silently_blends():
    """The whole point of the CARRY: build_audit must RAISE, never fall
    back to leave_one_out's silent claude_choices.get(hid, []) default."""
    atlas = _mini_atlas()
    choices = _complete_choices(atlas)
    del choices["p2"]

    with pytest.raises(ValueError, match="p2"):
        build_audit(atlas, choices, k=2)


# --- C2 CARRY #2: zero-norm signature must not NaN any arm's means ----------


def test_build_audit_zero_norm_signature_no_nan_in_any_arm():
    atlas = _mini_atlas()
    atlas["perturbations"].append({
        "id": "p5", "label": "p5", "type": "gene_ko", "domain": "d1", "cell_line": "X",
        "targets": ["p5"], "signature": [0.0] * 6,
    })
    choices = _complete_choices(atlas)

    audit = build_audit(atlas, choices, k=2)

    for arm in ("random_neighbors", "claude_neighbors", "cosine_neighbors", "shuffle_baseline"):
        assert not np.isnan(audit[arm]["mean"]["jaccard"])
        assert not np.isnan(audit[arm]["mean"]["directional"])


# --- GET /api/audit ------------------------------------------------------------


def _synthetic_full_audit() -> dict:
    atlas = _mini_atlas()
    choices = _complete_choices(atlas)
    return build_audit(atlas, choices, k=2)


def test_get_audit_returns_200_and_cached_audit(monkeypatch):
    import app

    synthetic = _synthetic_full_audit()
    monkeypatch.setattr(audit_api, "AUDIT", synthetic)

    from fastapi.testclient import TestClient
    test_client = TestClient(app.app)

    resp = test_client.get("/api/audit")

    assert resp.status_code == 200
    assert resp.json() == synthetic


def test_get_audit_returns_503_when_no_artifact(monkeypatch):
    import app

    monkeypatch.setattr(audit_api, "AUDIT", None)

    from fastapi.testclient import TestClient
    test_client = TestClient(app.app)

    resp = test_client.get("/api/audit")

    assert resp.status_code == 503
    assert "not precomputed" in resp.json()["detail"]
