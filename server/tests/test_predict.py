"""
Tests for Task C3: predict.py (the /api/predict prediction pipeline) and
the POST /api/predict endpoint in app.py.

No API key, no network, no real atlas.json: a small SYNTHETIC mini-atlas (6
perturbations, 8 genes, 2 domains) plus a FAKE Claude client stand in for
the real ones. The FAKE client's canned analog picks are asserted against
an INDEPENDENTLY computed predict_core.blend of the same atlas signatures,
proving predicted numbers come from the computed blend, never from a model
token.
"""

import sys
from pathlib import Path
from types import SimpleNamespace

import numpy as np
import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import json

import predict
from predict_core import blend as predict_core_blend
from predict_core import leave_one_out


# --- synthetic atlas ---------------------------------------------------------


def _mini_atlas() -> dict:
    """6 perturbations, 8 genes, 2 domains. A/A_near are near-identical
    (high coherence, same domain d1); B/B_near are near-identical in d2.
    C1/C2 are unrelated. X1/X2 are near-orthogonal (for the low-coherence
    test)."""
    shared_genes = [f"G{i}" for i in range(8)]
    perturbations = [
        {"id": "A", "label": "A KO", "type": "gene_ko", "domain": "d1",
         "cell_line": "X", "targets": ["A"],
         "signature": [8.0, -7.0, 6.0, -5.0, 4.0, -3.0, 2.0, -1.0]},
        {"id": "A_near", "label": "A_near KO", "type": "gene_ko", "domain": "d1",
         "cell_line": "X", "targets": ["A_near"],
         "signature": [8.1, -6.9, 6.1, -4.9, 4.1, -2.9, 1.9, -0.9]},
        {"id": "C1", "label": "C1 KO", "type": "gene_ko", "domain": "d1",
         "cell_line": "X", "targets": ["C1"],
         "signature": [-2.0, 1.0, -6.0, 8.0, -3.0, 5.0, -4.0, 7.0]},
        {"id": "B", "label": "B drug", "type": "drug", "domain": "d2",
         "cell_line": "Y", "targets": ["B"],
         "signature": [-1.0, 2.0, -3.0, 4.0, -5.0, 6.0, -7.0, 8.0]},
        {"id": "B_near", "label": "B_near drug", "type": "drug", "domain": "d2",
         "cell_line": "Y", "targets": ["B_near"],
         "signature": [-0.9, 2.1, -2.9, 4.1, -4.9, 6.1, -6.9, 8.1]},
        {"id": "C2", "label": "C2 drug", "type": "drug", "domain": "d2",
         "cell_line": "Y", "targets": ["C2"],
         "signature": [3.0, -6.0, 8.0, -1.0, 7.0, -4.0, 2.0, -5.0]},
        {"id": "X1", "label": "X1 KO", "type": "gene_ko", "domain": "d1",
         "cell_line": "X", "targets": ["X1"],
         "signature": [1.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0]},
        {"id": "X2", "label": "X2 KO", "type": "gene_ko", "domain": "d1",
         "cell_line": "X", "targets": ["X2"],
         "signature": [0.0, 1.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0]},
    ]
    return {"shared_genes": shared_genes, "perturbations": perturbations, "meta": {}}


@pytest.fixture(scope="module")
def atlas():
    return _mini_atlas()


@pytest.fixture(scope="module")
def audit(atlas):
    # k=2, n_boot small: fast, deterministic, key-free (claude_choices=None).
    return leave_one_out(atlas["perturbations"], k=2, claude_choices=None, n_boot=50)


# --- fake Claude client -------------------------------------------------------


class FakeClient:
    """Stands in for anthropic.Anthropic(): client.messages.create()
    returns canned text responses in order (first call = analog selection,
    second call = decision layer), mirroring the shape of the real SDK's
    Message (.content = list of text blocks). Records every call's kwargs
    so tests can assert on prompts/model if needed."""

    def __init__(self, responses: list):
        self.responses = responses
        self.calls = []
        self.messages = self

    def create(self, model, max_tokens, messages):
        self.calls.append({"model": model, "max_tokens": max_tokens, "messages": messages})
        idx = min(len(self.calls) - 1, len(self.responses) - 1)
        text = self.responses[idx]
        return SimpleNamespace(content=[SimpleNamespace(type="text", text=text)])


def _selection_response(analog_ids: list, targets=None, ptype="gene_ko") -> str:
    return json.dumps({
        "targets": targets or ["A"],
        "type": ptype,
        "analogs": [{"id": aid, "reason": f"biologically related to {aid}"} for aid in analog_ids],
    })


DECISION_RESPONSE = json.dumps({
    "mechanism": "The analogs share a pathway, so the predicted response follows the same axis.",
    "novelty": "Consistent with known biology, not a novel mechanism.",
    "worth_testing": {"verdict": "yes", "reason": "High agreement among analogs justifies a follow-up assay."},
})


# --- tests: deterministic computed blend -------------------------------------


def test_predict_de_genes_are_deterministic_blend_of_chosen_analogs(atlas, audit):
    client = FakeClient([_selection_response(["A", "A_near"]), DECISION_RESPONSE])

    result = predict.predict(client, "what if I knock out A?", atlas=atlas, audit=audit)

    by_id = {p["id"]: p for p in atlas["perturbations"]}
    expected_vector = predict_core_blend([by_id["A"]["signature"], by_id["A_near"]["signature"]])
    expected_order = np.argsort(-np.abs(expected_vector), kind="stable")

    assert result["status"] == "predicted"
    assert result["de_genes"] == [
        {
            "gene": atlas["shared_genes"][i],
            "direction": "up" if expected_vector[i] > 0 else "down",
            "score": round(float(abs(expected_vector[i])), 4),
        }
        for i in expected_order
    ]
    assert {a["id"] for a in result["analogs"]} == {"A", "A_near"}


def test_predict_de_genes_rank_within_significant_pool_not_clip_saturated_junk(audit):
    """Regression (2026-07-10 live test): the DE chart showed the same
    alphabetical wall of ±10 genes for every query. Root cause: the raw
    blended vector has ~130+ genes pinned at the clip cap (denominator-blowup
    artifacts in low-expression loci), so ranking the full vector by |value|
    surfaced only that junk and buried real DE at |1-2|. Fix: rank within the
    analogs' significant top_up/top_down pool and drop clip-saturated genes.
    This atlas encodes both traps: JUNK (+10, OUTSIDE the pool) and
    SAT_IN_POOL (+10, INSIDE the pool). Neither may appear; the real
    lower-magnitude genes must."""
    genes = ["JUNK", "REAL_DOWN", "REAL_UP", "SAT_IN_POOL", "FILLER"]
    up = [{"gene": "REAL_UP", "log2fc": 3.0}, {"gene": "SAT_IN_POOL", "log2fc": 19.0}]
    down = [{"gene": "REAL_DOWN", "log2fc": -4.0}]
    perts = [
        {"id": "P1", "label": "P1 KO", "type": "gene_ko", "domain": "d1",
         "cell_line": "X", "targets": ["P1"],
         "signature": [19.0, -4.0, 3.0, 19.0, 0.5], "top_up": up, "top_down": down},
        {"id": "P2", "label": "P2 KO", "type": "gene_ko", "domain": "d1",
         "cell_line": "X", "targets": ["P2"],
         "signature": [18.0, -4.2, 3.1, 18.0, 0.4], "top_up": up, "top_down": down},
    ]
    mini = {"shared_genes": genes, "perturbations": perts, "meta": {}}
    client = FakeClient([_selection_response(["P1", "P2"], targets="P1"), DECISION_RESPONSE])

    result = predict.predict(client, "knock out P1?", atlas=mini, audit=audit)

    reported = [g["gene"] for g in result["de_genes"]]
    # The +10-saturated genes are excluded whether or not they are in the pool.
    assert "JUNK" not in reported          # outside the significant pool
    assert "SAT_IN_POOL" not in reported   # in the pool but clip-saturated -> dropped
    # Real signal surfaces, ranked by |blend|, correct directions.
    assert reported == ["REAL_DOWN", "REAL_UP"]
    assert result["de_genes"][0]["direction"] == "down"
    assert result["de_genes"][1]["direction"] == "up"
    # Nothing reported sits at the clip cap.
    assert all(g["score"] < predict.CLIP_CAP for g in result["de_genes"])


def test_predict_high_confidence_when_within_domain_and_high_coherence(atlas, audit):
    client = FakeClient([_selection_response(["A", "A_near"]), DECISION_RESPONSE])

    result = predict.predict(client, "what if I knock out A?", atlas=atlas, audit=audit)

    assert result["confidence"]["level"] == "high"
    assert 0.0 <= result["confidence"]["score"] <= 1.0
    assert "A" in result["confidence"]["reason"] or "d1" in result["confidence"]["reason"]


# --- tests: low-confidence path (disagreeing analogs) ------------------------


def test_predict_low_confidence_when_analogs_disagree(atlas, audit):
    client = FakeClient([_selection_response(["X1", "X2"]), DECISION_RESPONSE])

    result = predict.predict(client, "what if I knock out X1?", atlas=atlas, audit=audit)

    assert result["status"] == "predicted"
    assert result["confidence"]["level"] == "low"
    assert result["confidence"]["reason"]
    # still a real computed blend of the two (disagreeing) analogs, not fabricated
    by_id = {p["id"]: p for p in atlas["perturbations"]}
    expected_vector = predict_core_blend([by_id["X1"]["signature"], by_id["X2"]["signature"]])
    assert len(result["de_genes"]) == len(expected_vector)


# --- tests: invalid analog ids dropped ---------------------------------------


def test_predict_drops_invalid_analog_ids(atlas, audit):
    client = FakeClient([_selection_response(["A", "BOGUS_ID", "A_near"]), DECISION_RESPONSE])

    result = predict.predict(client, "what if I knock out A?", atlas=atlas, audit=audit)

    assert {a["id"] for a in result["analogs"]} == {"A", "A_near"}
    assert "BOGUS_ID" not in result["analog_similarity"]

    by_id = {p["id"]: p for p in atlas["perturbations"]}
    expected_vector = predict_core_blend([by_id["A"]["signature"], by_id["A_near"]["signature"]])
    got_vector_abs_sorted = sorted((g["score"] for g in result["de_genes"]), reverse=True)
    expected_abs_sorted = sorted(round(float(v), 4) for v in np.abs(expected_vector))[::-1]
    assert got_vector_abs_sorted == expected_abs_sorted


# --- tests: honest failure (zero valid analogs) ------------------------------


def test_predict_honest_failure_when_all_analogs_bogus(atlas, audit):
    client = FakeClient([_selection_response(["NOPE", "ALSO_NOPE"]), DECISION_RESPONSE])

    result = predict.predict(client, "what if I knock out ZZZZ?", atlas=atlas, audit=audit)

    assert result["status"] == "predicted"
    assert result["confidence"]["level"] == "low"
    assert result["de_genes"] == []
    assert result["analogs"] == []
    assert "no close" in result["mechanism"].lower() or "lacks" in result["mechanism"].lower()
    # zero valid analogs -> only the analog-selection call happens, the
    # decision layer is never invoked (nothing real to ground it in).
    assert len(client.calls) == 1


def test_predict_honest_failure_when_zero_analogs_returned(atlas, audit):
    client = FakeClient([_selection_response([]), DECISION_RESPONSE])

    result = predict.predict(client, "what if I knock out ZZZZ?", atlas=atlas, audit=audit)

    assert result["status"] == "predicted"
    assert result["confidence"]["level"] == "low"
    assert result["de_genes"] == []


def test_predict_malformed_json_from_claude_is_honest_failure_not_a_crash(atlas, audit):
    client = FakeClient(["not valid json at all", DECISION_RESPONSE])

    result = predict.predict(client, "what if I knock out A?", atlas=atlas, audit=audit)

    assert result["status"] == "predicted"
    assert result["confidence"]["level"] == "low"
    assert result["de_genes"] == []


def test_predict_malformed_decision_json_is_honest_failure_not_a_crash(atlas, audit):
    """Analog selection succeeds (valid analogs, real computed blend), but
    the SECOND Claude call (decision layer) returns malformed JSON. predict()
    must still return the full valid schema: computed fields (de_genes,
    confidence, analogs) intact, mechanism/novelty/worth_testing falling
    back to empty/fallback values, no crash."""
    client = FakeClient([_selection_response(["A", "A_near"]), "not valid json at all"])

    result = predict.predict(client, "what if I knock out A?", atlas=atlas, audit=audit)

    assert result["status"] == "predicted"
    assert {a["id"] for a in result["analogs"]} == {"A", "A_near"}
    assert result["de_genes"] != []
    assert result["mechanism"] == ""
    assert result["novelty"] == ""
    assert result["worth_testing"] == {"verdict": "", "reason": ""}
    assert len(client.calls) == 2


# --- tests: analog-selection targets/type schema validation ------------------


def test_predict_coerces_bare_string_targets_to_list(atlas, audit):
    client = FakeClient([
        _selection_response(["A", "A_near"], targets="A"),
        DECISION_RESPONSE,
    ])

    result = predict.predict(client, "what if I knock out A?", atlas=atlas, audit=audit)

    assert result["targets"] == ["A"]


def test_predict_defaults_non_list_non_string_targets_to_empty_list(atlas, audit):
    client = FakeClient([
        _selection_response(["A", "A_near"], targets={"bad": "shape"}),
        DECISION_RESPONSE,
    ])

    result = predict.predict(client, "what if I knock out A?", atlas=atlas, audit=audit)

    assert result["targets"] == []


def test_predict_defaults_out_of_enum_type_to_gene_ko(atlas, audit):
    client = FakeClient([
        _selection_response(["A", "A_near"], ptype="not_a_real_type"),
        DECISION_RESPONSE,
    ])

    result = predict.predict(client, "what if I knock out A?", atlas=atlas, audit=audit)

    assert result["type"] == "gene_ko"


# --- tests: return-schema shape ----------------------------------------------


def test_predict_return_schema_has_all_required_fields(atlas, audit):
    client = FakeClient([_selection_response(["A", "A_near"]), DECISION_RESPONSE])

    result = predict.predict(client, "what if I knock out A?", atlas=atlas, audit=audit)

    for field in [
        "status", "query", "targets", "type", "confidence", "de_genes",
        "analogs", "mechanism", "novelty", "worth_testing", "provenance",
        "audit", "analog_similarity",
    ]:
        assert field in result, f"missing field {field}"

    assert result["status"] == "predicted"
    assert result["query"] == "what if I knock out A?"
    assert set(result["confidence"].keys()) == {"level", "score", "reason"}
    assert set(result["worth_testing"].keys()) == {"verdict", "reason"}
    for a in result["analogs"]:
        assert set(a.keys()) == {"id", "label", "domain", "reason", "similarity"}
    for g in result["de_genes"]:
        assert set(g.keys()) == {"gene", "direction", "score"}
        assert g["direction"] in ("up", "down")
    assert "Predicted, not measured" in result["provenance"]


# --- endpoint tests -----------------------------------------------------------


def test_post_predict_endpoint_returns_schema(monkeypatch):
    import app
    import engine

    monkeypatch.setattr(engine, "load_key", lambda: "dummy-test-key")

    canned = {
        "status": "predicted", "query": "q", "targets": ["A"], "type": "gene_ko",
        "confidence": {"level": "high", "score": 0.9, "reason": "r"},
        "de_genes": [], "analogs": [], "mechanism": "m", "novelty": "n",
        "worth_testing": {"verdict": "yes", "reason": "r"},
        "provenance": "p", "audit": {}, "analog_similarity": {},
    }
    monkeypatch.setattr(app.predict, "predict", lambda client, query: canned)

    from fastapi.testclient import TestClient
    test_client = TestClient(app.app)

    resp = test_client.post("/api/predict", json={"query": "what if I knock out A?"})

    assert resp.status_code == 200
    assert resp.json() == canned


def test_post_predict_missing_key_returns_honest_error_not_500(monkeypatch):
    import app
    import engine

    def boom():
        raise SystemExit("No ANTHROPIC_API_KEY in environment or .env")

    monkeypatch.setattr(engine, "load_key", boom)

    def predict_must_not_run(*a, **k):
        raise AssertionError("predict should not be called when the key is missing")

    monkeypatch.setattr(app.predict, "predict", predict_must_not_run)

    from fastapi.testclient import TestClient
    test_client = TestClient(app.app)

    resp = test_client.post("/api/predict", json={"query": "what if I knock out A?"})

    assert resp.status_code != 500
    assert resp.status_code == 503
    assert "ANTHROPIC_API_KEY" in resp.json()["detail"]
