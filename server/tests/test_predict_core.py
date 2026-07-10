"""
Tests for Task C2: predict_core.py, the pure deterministic math core of the
leave-one-out self-audit (Phase C). No API key, no file I/O, no network: a
small SYNTHETIC mini-atlas (6 perturbations, 8 genes) stands in for the real
server/atlas.json so these tests are fast and fully self-contained. C3 wires
this module to the real atlas; that wiring is out of scope here.

Synthetic atlas design (see _mini_atlas): two domains ("d1", "d2"), each
with one near-identical pair (so cosine_neighbors has an obvious correct
pick to hand-check against) plus a third, unrelated perturbation per domain
(so random_neighbors has real room to do worse).
"""

import sys
from pathlib import Path

import numpy as np
import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from predict_core import (
    blend,
    clip_signature,
    cosine_neighbors,
    cosine_similarity,
    leave_one_out,
    overlap,
    random_neighbors,
)


def _mini_atlas():
    """6 perturbations, 8 genes, two domains. A/A_near and B/B_near are each
    near-identical pairs (small noise only); C1/C2 are deliberately
    unrelated to everything else -- distinct, non-symmetric per-gene
    magnitudes so a random neighbor pick, or a shuffled-gene comparison,
    has real room to underperform the near-identical pair's cosine/claude
    pick (a signature like [5,-5,3,-3,...] with repeated |values| lets
    shuffled genes coincidentally still sign-match; distinct magnitudes
    avoid that)."""
    return [
        {"id": "A", "domain": "d1", "signature": [8.0, -7.0, 6.0, -5.0, 4.0, -3.0, 2.0, -1.0]},
        {"id": "A_near", "domain": "d1", "signature": [8.1, -6.9, 6.1, -4.9, 4.1, -2.9, 1.9, -0.9]},
        {"id": "C1", "domain": "d1", "signature": [-2.0, 1.0, -6.0, 8.0, -3.0, 5.0, -4.0, 7.0]},
        {"id": "B", "domain": "d2", "signature": [-1.0, 2.0, -3.0, 4.0, -5.0, 6.0, -7.0, 8.0]},
        {"id": "B_near", "domain": "d2", "signature": [-0.9, 2.1, -2.9, 4.1, -4.9, 6.1, -6.9, 8.1]},
        {"id": "C2", "domain": "d2", "signature": [3.0, -6.0, 8.0, -1.0, 7.0, -4.0, 2.0, -5.0]},
    ]


# --- clip_signature ----------------------------------------------------------


def test_clip_signature_clips_to_cap():
    out = clip_signature([1.0, -20.0, 19.0, -3.0], cap=10.0)
    assert list(out) == [1.0, -10.0, 10.0, -3.0]


def test_clip_signature_default_cap_is_ten():
    out = clip_signature([15.0, -15.0])
    assert list(out) == [10.0, -10.0]


def test_clip_signature_returns_ndarray():
    out = clip_signature([1.0, 2.0])
    assert isinstance(out, np.ndarray)


# --- cosine_similarity ---------------------------------------------------


def test_cosine_similarity_identical_vectors_is_one():
    assert cosine_similarity([1.0, 2.0, 3.0], [1.0, 2.0, 3.0]) == pytest.approx(1.0)


def test_cosine_similarity_opposite_vectors_is_minus_one():
    assert cosine_similarity([1.0, 2.0, 3.0], [-1.0, -2.0, -3.0]) == pytest.approx(-1.0)


def test_cosine_similarity_zero_norm_returns_zero_not_nan():
    result = cosine_similarity([0.0, 0.0, 0.0], [1.0, 2.0, 3.0])
    assert result == 0.0
    assert not np.isnan(result)


def test_cosine_similarity_both_zero_norm_returns_zero():
    result = cosine_similarity([0.0, 0.0], [0.0, 0.0])
    assert result == 0.0
    assert not np.isnan(result)


def test_clip_signature_tames_outlier_dominated_case():
    """Robustness requirement (C1 review catch, BINDING): a and b are
    identical except b has one gene spiked far outside the shared range.
    Clipping both to the default cap must make them MORE similar (closer
    to their true underlying agreement) than the raw, outlier-dominated
    cosine similarity."""
    a = [1.0] * 7 + [1.0]
    b = [1.0] * 7 + [19.0]

    raw_sim = cosine_similarity(a, b)
    clipped_sim = cosine_similarity(clip_signature(a), clip_signature(b))

    assert clipped_sim > raw_sim


# --- cosine_neighbors ------------------------------------------------------


def test_cosine_neighbors_picks_the_near_identical_perturbation():
    atlas = _mini_atlas()
    a = next(p for p in atlas if p["id"] == "A")
    neighbors = cosine_neighbors(a["signature"], atlas, k=1, exclude_id="A")
    assert neighbors == ["A_near"]


def test_cosine_neighbors_never_returns_exclude_id():
    atlas = _mini_atlas()
    a = next(p for p in atlas if p["id"] == "A")
    neighbors = cosine_neighbors(a["signature"], atlas, k=5, exclude_id="A")
    assert "A" not in neighbors
    assert len(neighbors) == 5


def test_cosine_neighbors_returns_fewer_if_atlas_too_small():
    atlas = _mini_atlas()[:2]  # A, A_near only
    a = atlas[0]
    neighbors = cosine_neighbors(a["signature"], atlas, k=5, exclude_id="A")
    assert neighbors == ["A_near"]


def test_cosine_neighbors_deterministic_tie_break_by_id():
    # two perturbations with identical signatures -> identical similarity;
    # tie must break by id (ascending) for determinism.
    atlas = [
        {"id": "z", "domain": "d", "signature": [1.0, 0.0]},
        {"id": "y", "domain": "d", "signature": [1.0, 0.0]},
        {"id": "q", "domain": "d", "signature": [1.0, 0.0]},
    ]
    neighbors = cosine_neighbors([1.0, 0.0], atlas, k=3, exclude_id="q")
    assert neighbors == ["y", "z"]


# --- random_neighbors --------------------------------------------------------


def test_random_neighbors_never_returns_exclude_id():
    atlas = _mini_atlas()
    neighbors = random_neighbors(atlas, k=5, exclude_id="A", seed=0)
    assert "A" not in neighbors
    assert len(neighbors) == 5


def test_random_neighbors_deterministic_under_fixed_seed():
    atlas = _mini_atlas()
    n1 = random_neighbors(atlas, k=3, exclude_id="A", seed=42)
    n2 = random_neighbors(atlas, k=3, exclude_id="A", seed=42)
    assert n1 == n2


def test_random_neighbors_different_seeds_can_differ():
    atlas = _mini_atlas()
    n1 = random_neighbors(atlas, k=3, exclude_id="A", seed=1)
    n2 = random_neighbors(atlas, k=3, exclude_id="A", seed=2)
    assert n1 != n2


def test_random_neighbors_returns_fewer_if_atlas_too_small():
    atlas = _mini_atlas()[:2]  # A, A_near only
    neighbors = random_neighbors(atlas, k=5, exclude_id="A", seed=0)
    assert neighbors == ["A_near"]


def test_random_neighbors_no_replacement():
    atlas = _mini_atlas()
    neighbors = random_neighbors(atlas, k=5, exclude_id="A", seed=7)
    assert len(neighbors) == len(set(neighbors))


# --- blend -------------------------------------------------------------------


def test_blend_uniform_mean_no_weights():
    sigs = [[1.0, 2.0, 3.0], [3.0, 4.0, 5.0]]
    out = blend(sigs)
    assert list(out) == pytest.approx([2.0, 3.0, 4.0])


def test_blend_weighted_mean():
    sigs = [[1.0, 0.0], [0.0, 1.0]]
    out = blend(sigs, weights=[3.0, 1.0])
    assert list(out) == pytest.approx([0.75, 0.25])


def test_blend_clips_signatures_before_averaging():
    sigs = [[1.0, 20.0], [1.0, 0.0]]
    out = blend(sigs, cap=10.0)
    # 20.0 clipped to 10.0 before averaging -> (10.0 + 0.0) / 2 = 5.0
    assert list(out) == pytest.approx([1.0, 5.0])


def test_blend_length_matches_signature_length():
    sigs = [[1.0, 2.0, 3.0, 4.0]]
    out = blend(sigs)
    assert len(out) == 4


# --- overlap -------------------------------------------------------------


def test_directional_hand_checked_both_signs_match():
    pred = [2.0, -3.0, 0.1]
    true = [5.0, -1.0, -0.2]
    out = overlap(pred, true, n=2)
    # top-2 pred genes by |value|: idx1 (3.0), idx0 (2.0), both sign-match.
    assert out["directional"] == pytest.approx(1.0)


def test_directional_hand_checked_zero_true_is_a_mismatch():
    pred = [5.0, 3.0]
    true = [0.0, 1.0]
    out = overlap(pred, true, n=2)
    # idx0: true==0 -> mismatch. idx1: pred>0, true>0 -> match. 1/2.
    assert out["directional"] == pytest.approx(0.5)


def test_jaccard_hand_checked():
    pred = [5.0, 0.0, 3.0, 0.0, 0.0]
    true = [4.0, 0.0, 0.0, 0.0, 6.0]
    out = overlap(pred, true, n=2)
    # top-2 pred idx {0, 2}; top-2 true idx {0, 4}; intersection {0},
    # union {0, 2, 4} -> 1/3.
    assert out["jaccard"] == pytest.approx(1.0 / 3.0)


def test_jaccard_identical_signatures_is_one():
    sig = [5.0, -3.0, 1.0, 0.2]
    out = overlap(sig, sig, n=2)
    assert out["jaccard"] == pytest.approx(1.0)
    assert out["directional"] == pytest.approx(1.0)


def test_overlap_n_larger_than_signature_length_uses_all_genes():
    pred = [1.0, -1.0]
    true = [1.0, -1.0]
    out = overlap(pred, true, n=50)
    assert out["jaccard"] == pytest.approx(1.0)
    assert out["directional"] == pytest.approx(1.0)


# --- leave_one_out -----------------------------------------------------------


def _near_identical_claude_choices():
    """Best-case injected picks: each held-out's k=1 claude neighbor is its
    known near-identical partner (or the other domain's anchor for the
    unrelated C1/C2 perturbations, which have no near-identical partner)."""
    return {
        "A": ["A_near"],
        "A_near": ["A"],
        "C1": ["A"],
        "B": ["B_near"],
        "B_near": ["B"],
        "C2": ["B"],
    }


def test_leave_one_out_n_equals_number_of_perturbations():
    atlas = _mini_atlas()
    out = leave_one_out(atlas, k=1, seed=0, n_boot=200)
    assert out["n"] == 6


def test_leave_one_out_cosine_beats_random_on_structured_atlas():
    atlas = _mini_atlas()
    out = leave_one_out(atlas, k=1, seed=0, n_boot=200, n=3)
    assert out["cosine_neighbors"]["mean"]["directional"] > out["random_neighbors"]["mean"]["directional"]
    assert out["cosine_neighbors"]["mean"]["jaccard"] > out["random_neighbors"]["mean"]["jaccard"]


def test_leave_one_out_claude_choices_beats_random():
    atlas = _mini_atlas()
    out = leave_one_out(atlas, k=1, claude_choices=_near_identical_claude_choices(), seed=0, n_boot=200, n=3)
    assert out["claude_neighbors"]["mean"]["directional"] > out["random_neighbors"]["mean"]["directional"]


def test_leave_one_out_omits_claude_arm_when_choices_none():
    atlas = _mini_atlas()
    out = leave_one_out(atlas, k=1, claude_choices=None, seed=0, n_boot=200)
    assert "claude_neighbors" not in out


def test_leave_one_out_shuffle_baseline_is_lowest():
    """shuffle_baseline reuses cosine_neighbors' (best) prediction against a
    gene-shuffled truth, so it isolates whether the overlap metric itself
    requires real correspondence. Checked on `directional`: with only 8
    genes and top-n=3, `jaccard`'s combinatorics are noisy at n=6
    held-outs, so directional (the finer-grained, sign-based metric) is the
    reliable hand-check here."""
    atlas = _mini_atlas()
    out = leave_one_out(atlas, k=1, claude_choices=_near_identical_claude_choices(), seed=0, n_boot=200, n=3)
    shuffle_d = out["shuffle_baseline"]["mean"]["directional"]
    for arm in ("random_neighbors", "claude_neighbors", "cosine_neighbors"):
        assert shuffle_d <= out[arm]["mean"]["directional"]


def test_leave_one_out_arm_difference_ci_deterministic_and_ordered():
    atlas = _mini_atlas()
    out1 = leave_one_out(atlas, k=1, claude_choices=_near_identical_claude_choices(), seed=0, n_boot=500, n=3)
    out2 = leave_one_out(atlas, k=1, claude_choices=_near_identical_claude_choices(), seed=0, n_boot=500, n=3)
    assert out1["arm_difference_ci"] == out2["arm_difference_ci"]

    ci = out1["arm_difference_ci"]["directional"]
    assert ci["ci_low"] <= ci["mean_diff"] <= ci["ci_high"]


def test_leave_one_out_arm_difference_ci_reports_cosine_vs_random_when_no_claude():
    atlas = _mini_atlas()
    out = leave_one_out(atlas, k=1, claude_choices=None, seed=0, n_boot=200)
    assert out["arm_difference_ci"]["pair"] == "cosine_minus_random"


def test_leave_one_out_arm_difference_ci_reports_claude_vs_random_when_claude_given():
    atlas = _mini_atlas()
    out = leave_one_out(atlas, k=1, claude_choices=_near_identical_claude_choices(), seed=0, n_boot=200)
    assert out["arm_difference_ci"]["pair"] == "claude_minus_random"


def test_leave_one_out_per_perturbation_and_domain_breakdown_present():
    atlas = _mini_atlas()
    out = leave_one_out(atlas, k=1, seed=0, n_boot=200)
    cosine = out["cosine_neighbors"]
    assert len(cosine["per_perturbation"]) == 6
    for entry in cosine["per_perturbation"]:
        assert {"id", "domain", "jaccard", "directional"}.issubset(entry.keys())
    assert "within_domain" in cosine and "cross_domain" in cosine
    assert "jaccard" in cosine["within_domain"] and "directional" in cosine["within_domain"]


def test_leave_one_out_no_nan_anywhere():
    atlas = _mini_atlas()
    out = leave_one_out(atlas, k=1, claude_choices=_near_identical_claude_choices(), seed=0, n_boot=200)

    def _walk(obj):
        if isinstance(obj, dict):
            for v in obj.values():
                _walk(v)
        elif isinstance(obj, list):
            for v in obj:
                _walk(v)
        elif isinstance(obj, float):
            assert not np.isnan(obj)

    _walk(out)
