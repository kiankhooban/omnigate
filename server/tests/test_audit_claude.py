"""
Tests for the Task C5 committed artifact (server/audit_claude.json), built
once by precompute_audit.py from real Claude analog picks. Mirrors
test_atlas.py's pattern of loading the committed file directly -- no API
key, no rebuild needed to run these tests.
"""

import json
import sys
from pathlib import Path

SCRIPT_DIR = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(SCRIPT_DIR))

from predict import LOO_K  # noqa: E402

ATLAS_PATH = SCRIPT_DIR / "atlas.json"
AUDIT_CLAUDE_PATH = SCRIPT_DIR / "audit_claude.json"


def _load_atlas():
    with open(ATLAS_PATH) as f:
        return json.load(f)


def _load_audit_claude():
    with open(AUDIT_CLAUDE_PATH) as f:
        return json.load(f)


def test_audit_claude_file_exists():
    assert AUDIT_CLAUDE_PATH.exists(), "run `uv run python precompute_audit.py` from server/ first"


def test_audit_claude_k_matches_loo_k():
    audit_claude = _load_audit_claude()
    assert audit_claude["k"] == LOO_K


def test_audit_claude_choices_complete_for_every_atlas_id():
    """C2 CARRY #1 (binding), checked against the REAL committed artifact:
    every atlas id has a non-empty, valid, self-excluding, duplicate-free
    neighbor list."""
    atlas = _load_atlas()
    audit_claude = _load_audit_claude()
    atlas_ids = {p["id"] for p in atlas["perturbations"]}
    choices = audit_claude["choices"]

    assert atlas_ids == set(choices.keys())
    for hid, ids in choices.items():
        assert len(ids) > 0, f"{hid}: empty neighbor list"
        assert hid not in ids, f"{hid}: contains itself"
        assert len(set(ids)) == len(ids), f"{hid}: duplicate neighbor ids"
        assert all(nid in atlas_ids for nid in ids), f"{hid}: invalid neighbor id(s)"


def test_audit_claude_meta_present():
    audit_claude = _load_audit_claude()
    assert audit_claude["meta"]["n_perturbations"] == len(audit_claude["choices"])
    assert audit_claude["meta"]["model"]
    assert audit_claude["meta"]["note"]
