"""
Tests for app.py: GET /api/datasets and POST /api/analyze.

POST /api/analyze is tested WITHOUT any API key and WITHOUT any real
Anthropic call: engine.analyze and engine.load_key are monkeypatched, so
importing and exercising the app never touches .env or the network. This
also proves the endpoint reads the key lazily (inside the request
generator), not at import time: if it read the key at import time, the
monkeypatch below (applied after import, per-test) would be too late to
intercept it and these tests would fail with "No ANTHROPIC_API_KEY".
"""

import json
import sys
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import app
import engine

client = TestClient(app.app)


def _parse_sse(body: str) -> list:
    """Parse raw SSE response text ("data: {...}\\n\\n" frames) back into a
    list of event dicts, in order."""
    events = []
    for line in body.splitlines():
        if line.startswith("data: "):
            events.append(json.loads(line[len("data: "):]))
    return events


# --- canned event sequences, mimicking engine.analyze's real contract -------

NORMAL_EVENTS = [
    {"type": "code_delta", "text": "result "},
    {"type": "code_delta", "text": "= {}"},
    {"type": "code_done", "attempt": 1, "code": "result = {}"},
    {"type": "run_start", "attempt": 1},
    {"type": "result", "result": {"n_obs": 30}},
    {"type": "figure", "png_b64": "AAAA"},
    {"type": "interpretation", "text": "There are 30 cells."},
    {"type": "done", "attempts": 1},
]

ERROR_THEN_SUCCESS_EVENTS = [
    {"type": "code_delta", "text": "bad"},
    {"type": "code_done", "attempt": 1, "code": "bad"},
    {"type": "run_start", "attempt": 1},
    {"type": "run_error", "attempt": 1, "traceback": "SyntaxError: boom"},
    {"type": "run_retry", "attempt": 2},
    {"type": "code_delta", "text": "good"},
    {"type": "code_done", "attempt": 2, "code": "good"},
    {"type": "run_start", "attempt": 2},
    {"type": "result", "result": {"n_obs": 30}},
    {"type": "figure", "png_b64": "AAAA"},
    {"type": "interpretation", "text": "There are 30 cells."},
    {"type": "done", "attempts": 2},
]


@pytest.fixture
def no_key(monkeypatch):
    """engine.load_key() must never actually read .env/environment in these
    tests: stub it to a dummy value. Since analyze is also mocked below,
    this dummy key is never sent anywhere real."""
    monkeypatch.setattr(engine, "load_key", lambda: "dummy-test-key")


def test_get_datasets_still_works():
    resp = client.get("/api/datasets")
    assert resp.status_code == 200
    assert len(resp.json()) == 3


def test_post_analyze_streams_normal_run_sequence(no_key, monkeypatch):
    def fake_analyze(client_arg, dataset_id, question, max_attempts=4, history=None):
        assert dataset_id == "papalexi"
        assert question == "how many cells?"
        yield from NORMAL_EVENTS

    monkeypatch.setattr(engine, "analyze", fake_analyze)

    resp = client.post(
        "/api/analyze",
        json={"dataset_id": "papalexi", "question": "how many cells?"},
    )

    assert resp.status_code == 200
    assert resp.headers["content-type"].startswith("text/event-stream")

    events = _parse_sse(resp.text)
    types = [e["type"] for e in events]

    # one or more code_delta, then code_done, run_start, result, figure,
    # interpretation, done
    code_done_idx = types.index("code_done")
    assert code_done_idx >= 1
    assert all(t == "code_delta" for t in types[:code_done_idx])
    assert types[code_done_idx:] == [
        "code_done", "run_start", "result", "figure", "interpretation", "done",
    ]
    assert events[-1]["attempts"] == 1


def test_post_analyze_streams_error_then_retry_then_success(no_key, monkeypatch):
    def fake_analyze(client_arg, dataset_id, question, max_attempts=4, history=None):
        yield from ERROR_THEN_SUCCESS_EVENTS

    monkeypatch.setattr(engine, "analyze", fake_analyze)

    resp = client.post(
        "/api/analyze",
        json={"dataset_id": "papalexi", "question": "how many cells?"},
    )

    events = _parse_sse(resp.text)
    types = [e["type"] for e in events]

    run_error_idx = types.index("run_error")
    run_retry_idx = types.index("run_retry")
    result_idx = types.index("result")
    done_idx = types.index("done")

    assert run_error_idx < run_retry_idx < result_idx < done_idx
    assert events[run_error_idx]["attempt"] == 1
    assert events[run_retry_idx]["attempt"] == 2
    assert events[-1]["attempts"] == 2


def test_post_analyze_streams_failed_event_on_honest_failure(no_key, monkeypatch):
    def fake_analyze(client_arg, dataset_id, question, max_attempts=4, history=None):
        yield {"type": "code_done", "attempt": 1, "code": "x"}
        yield {"type": "run_start", "attempt": 1}
        yield {"type": "run_error", "attempt": 1, "traceback": "boom"}
        yield {"type": "failed", "reason": "boom"}

    monkeypatch.setattr(engine, "analyze", fake_analyze)

    resp = client.post(
        "/api/analyze",
        json={"dataset_id": "papalexi", "question": "how many cells?"},
    )

    events = _parse_sse(resp.text)
    assert events[-1]["type"] == "failed"
    assert events[-1]["reason"] == "boom"


def test_post_analyze_streams_failed_frame_on_missing_key(monkeypatch):
    # Missing-key path: engine.load_key() raises SystemExit (a BaseException,
    # NOT an Exception) when no key is configured. The endpoint must catch it
    # and stream an honest `failed` frame rather than truncating the response
    # with no terminal event. NOTE: no `no_key` fixture here -- we WANT
    # load_key to raise, and analyze must never be reached.
    def boom():
        raise SystemExit("No ANTHROPIC_API_KEY in environment or .env")

    monkeypatch.setattr(engine, "load_key", boom)

    def analyze_must_not_run(*a, **k):
        raise AssertionError("analyze should not be called when the key is missing")

    monkeypatch.setattr(engine, "analyze", analyze_must_not_run)

    resp = client.post(
        "/api/analyze",
        json={"dataset_id": "papalexi", "question": "how many cells?"},
    )

    assert resp.status_code == 200  # stream opened cleanly, did not 500
    events = _parse_sse(resp.text)
    failed = [e for e in events if e["type"] == "failed"]
    assert len(failed) == 1
    assert failed[0]["reason"]
    # The reason is the load_key message, never the key itself.
    assert "ANTHROPIC_API_KEY" in failed[0]["reason"]


# --- Phase F refine loop: `history` field on POST /api/analyze -------------


def test_post_analyze_forwards_history_to_engine(no_key, monkeypatch):
    captured = {}

    def fake_analyze(client_arg, dataset_id, question, max_attempts=4, history=None):
        captured["history"] = history
        yield from NORMAL_EVENTS

    monkeypatch.setattr(engine, "analyze", fake_analyze)

    history = [{"question": "how many cells?", "code": "result = {}", "result": {"n_obs": 30}}]
    resp = client.post(
        "/api/analyze",
        json={"dataset_id": "papalexi", "question": "now refine it", "history": history},
    )

    assert resp.status_code == 200
    assert captured["history"] == history


def test_post_analyze_without_history_calls_engine_with_no_history(no_key, monkeypatch):
    captured = {}

    def fake_analyze(client_arg, dataset_id, question, max_attempts=4, history=None):
        captured["history"] = history
        yield from NORMAL_EVENTS

    monkeypatch.setattr(engine, "analyze", fake_analyze)

    resp = client.post(
        "/api/analyze",
        json={"dataset_id": "papalexi", "question": "how many cells?"},
    )

    assert resp.status_code == 200
    assert not captured["history"]  # None or empty, never a truthy garbage value


def test_post_analyze_malformed_history_string_does_not_crash(no_key, monkeypatch):
    # A string where a list is expected must never surface as a 500: FastAPI's
    # own request validation rejects the wrong top-level type before the
    # handler runs at all.
    def analyze_must_not_run(*a, **k):
        raise AssertionError("analyze should not be called with a malformed body")

    monkeypatch.setattr(engine, "analyze", analyze_must_not_run)

    resp = client.post(
        "/api/analyze",
        json={"dataset_id": "papalexi", "question": "q", "history": "not-a-list"},
    )

    assert resp.status_code != 500
    assert resp.status_code == 422  # pydantic request-validation rejection


def test_post_analyze_malformed_history_items_are_dropped_not_crashed(no_key, monkeypatch):
    # A list where individual turns are malformed (wrong shape) must not
    # crash the request: malformed entries are dropped, valid ones survive.
    captured = {}

    def fake_analyze(client_arg, dataset_id, question, max_attempts=4, history=None):
        captured["history"] = history
        yield from NORMAL_EVENTS

    monkeypatch.setattr(engine, "analyze", fake_analyze)

    good_turn = {"question": "q1", "code": "c1", "result": {"n_obs": 1}}
    bad_turns = [
        "just a string",
        {"question": "missing code and result"},
        {"question": "q", "code": "c", "result": "not-a-dict"},
    ]
    resp = client.post(
        "/api/analyze",
        json={"dataset_id": "papalexi", "question": "q", "history": [good_turn] + bad_turns},
    )

    assert resp.status_code == 200
    assert captured["history"] == [good_turn]


def test_post_analyze_history_all_malformed_becomes_none(no_key, monkeypatch):
    captured = {}

    def fake_analyze(client_arg, dataset_id, question, max_attempts=4, history=None):
        captured["history"] = history
        yield from NORMAL_EVENTS

    monkeypatch.setattr(engine, "analyze", fake_analyze)

    resp = client.post(
        "/api/analyze",
        json={"dataset_id": "papalexi", "question": "q", "history": ["bogus", 123]},
    )

    assert resp.status_code == 200
    assert captured["history"] is None


def test_post_analyze_never_calls_real_load_key_when_stubbed(no_key, monkeypatch):
    # Sanity check on key hygiene: with load_key monkeypatched, no
    # SystemExit is raised even though there is no ANTHROPIC_API_KEY or
    # .env in this environment, proving the real load_key() body (file
    # read) never executes here.
    monkeypatch.setattr(engine, "analyze", lambda *a, **k: iter([{"type": "done", "attempts": 1}]))

    resp = client.post(
        "/api/analyze",
        json={"dataset_id": "papalexi", "question": "q"},
    )
    assert resp.status_code == 200
    events = _parse_sse(resp.text)
    assert events[-1]["type"] == "done"
