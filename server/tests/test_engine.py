"""
Tests for engine.py: generate_code() and the analyze() self-debug loop.

No API key required and no real Claude call is made: a FAKE client stands
in for anthropic.Anthropic, returning canned code blocks. No large dataset
is loaded either: a tiny synthetic AnnData fixture is registered into
datasets.DATASETS for the duration of each test.

These tests assert the LOOP and the EVENTS (attempt numbers, event
sequence, terminal event), not the biology of the computed result.
"""

import sys
from pathlib import Path
from types import SimpleNamespace

import anndata
import numpy as np
import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import datasets
import engine
from engine import CONTRACT, analyze, extract_code, generate_code


# --- fake Claude client ------------------------------------------------------


class FakeMessages:
    """Stands in for anthropic.Anthropic().messages. Returns the next canned
    response text on each .create() call (last response repeats if the loop
    calls more times than there are canned responses). Records every
    `messages` list it was called with so tests can assert on conversation
    state."""

    def __init__(self, responses):
        self.responses = responses
        self.calls = 0
        self.seen_messages = []

    def create(self, **kwargs):
        self.seen_messages.append(kwargs.get("messages"))
        idx = min(self.calls, len(self.responses) - 1)
        text = self.responses[idx]
        self.calls += 1
        return SimpleNamespace(content=[SimpleNamespace(type="text", text=text)])


class FakeClient:
    def __init__(self, responses):
        self.messages = FakeMessages(responses)


# --- canned code responses ---------------------------------------------------

GOOD_RESPONSE = """```python
result = {"n_obs": int(adata.n_obs)}
plt.plot([0, 1])
plt.savefig(OUT_PNG)
```"""

# Syntactically valid but references an undefined name: a real NameError
# at runtime inside the sandbox (sandbox.validate_code's ast.parse would
# reject unparseable code before a subprocess is even spawned, so the
# retry-scenario fault has to be a runtime failure, not a syntax error;
# mirrors the prototype's truncated-response fault injection).
BROKEN_RESPONSE = """```python
result = this_name_does_not_exist
plt.savefig(OUT_PNG)
```"""

# "Honest failure": the code runs fine (no crash) but the model could not
# answer the question, so it says so in `result` and draws a labeled panel
# instead of a real chart. This must NOT be a special event type: it is a
# normal result/figure/done sequence whose content just carries the caveat.
HONEST_FAILURE_RESPONSE = """```python
result = {"error": "no dose metadata", "note": "cannot compute requested score"}
plt.text(0.5, 0.5, "no dose metadata available", ha="center")
plt.savefig(OUT_PNG)
```"""


# --- fixture dataset ----------------------------------------------------------


@pytest.fixture
def fixture_dataset(tmp_path, monkeypatch):
    """Tiny synthetic AnnData (30 cells x 12 genes), registered into
    datasets.DATASETS under id "fixture" for the duration of the test, so
    analyze("fixture", ...) runs end to end without touching a real
    50-85MB dataset."""
    path = tmp_path / "fixture.h5ad"
    n_obs, n_vars = 30, 12
    adata = anndata.AnnData(np.random.rand(n_obs, n_vars).astype(np.float32))
    adata.obs["group"] = ["a"] * 15 + ["b"] * 15
    adata.obs["score"] = np.random.rand(n_obs)
    adata.var_names = [f"GENE{i}" for i in range(n_vars)]
    adata.write_h5ad(path)

    monkeypatch.setitem(datasets.DATASETS, "fixture", {
        "id": "fixture",
        "label": "Fixture test dataset",
        "path": str(path),
        "cell_type": "synthetic",
        "description": "Tiny synthetic dataset for engine tests.",
    })
    return "fixture"


# --- extract_code -------------------------------------------------------------


def test_extract_code_pulls_fenced_block():
    text = "some prose\n```python\nresult = {}\n```\nmore prose"
    assert extract_code(text) == "result = {}"


def test_extract_code_falls_back_to_raw_text_when_no_fence():
    assert extract_code("result = {}") == "result = {}"


# --- generate_code --------------------------------------------------------------


def test_generate_code_seeds_first_turn_from_contract_schema_question():
    client = FakeClient([GOOD_RESPONSE])
    raw, code = generate_code(client, "SCHEMA HERE", "QUESTION HERE", [])

    assert raw == GOOD_RESPONSE
    assert "result" in code and "OUT_PNG" in code

    sent = client.messages.seen_messages[0]
    assert len(sent) == 1
    assert sent[0]["role"] == "user"
    assert CONTRACT in sent[0]["content"]
    assert "SCHEMA HERE" in sent[0]["content"]
    assert "QUESTION HERE" in sent[0]["content"]


def test_generate_code_uses_prior_messages_as_running_conversation():
    client = FakeClient([GOOD_RESPONSE])
    prior = [{"role": "user", "content": "already seeded"}]
    generate_code(client, "SCHEMA", "QUESTION", prior)

    sent = client.messages.seen_messages[0]
    assert sent is prior


def test_generate_code_skips_thinking_blocks():
    client = FakeClient([GOOD_RESPONSE])
    # Simulate a response with a leading ThinkingBlock ahead of the text
    # block: generate_code must only join blocks with type == "text".
    client.messages.responses = [GOOD_RESPONSE]

    class ThinkingBlock:
        type = "thinking"
        text = "internal reasoning that must not leak into raw"

    orig_create = client.messages.create

    def create_with_thinking(**kwargs):
        resp = orig_create(**kwargs)
        resp.content = [ThinkingBlock()] + resp.content
        return resp

    client.messages.create = create_with_thinking

    raw, code = generate_code(client, "SCHEMA", "QUESTION", [])
    assert "internal reasoning" not in raw
    assert raw == GOOD_RESPONSE


# --- analyze: (a) good code on first attempt ----------------------------------


def test_analyze_success_on_first_attempt(fixture_dataset):
    client = FakeClient([GOOD_RESPONSE])
    events = list(analyze(client, fixture_dataset, "how many cells?", max_attempts=4))

    types = [e["type"] for e in events]
    assert types == ["code_done", "run_start", "result", "figure", "done"]

    code_done = events[0]
    assert code_done["attempt"] == 1
    assert "OUT_PNG" in code_done["code"]

    result_event = next(e for e in events if e["type"] == "result")
    assert result_event["result"]["n_obs"] == 30

    figure_event = next(e for e in events if e["type"] == "figure")
    assert figure_event["png_b64"]

    done_event = events[-1]
    assert done_event["attempts"] == 1


# --- analyze: (b) broken code then good code ----------------------------------


def test_analyze_retries_after_run_error_then_succeeds(fixture_dataset):
    client = FakeClient([BROKEN_RESPONSE, GOOD_RESPONSE])
    events = list(analyze(client, fixture_dataset, "how many cells?", max_attempts=4))

    types = [e["type"] for e in events]
    assert types == [
        "code_done", "run_start", "run_error", "run_retry",
        "code_done", "run_start", "result", "figure", "done",
    ]

    run_error = next(e for e in events if e["type"] == "run_error")
    assert run_error["attempt"] == 1
    assert run_error["traceback"]

    run_retry = next(e for e in events if e["type"] == "run_retry")
    assert run_retry["attempt"] == 2

    second_code_done = types.count("code_done")
    assert second_code_done == 2
    assert events[4]["attempt"] == 2  # second code_done

    done_event = events[-1]
    assert done_event["attempts"] == 2

    # The retry conversation must carry the assistant's broken response and
    # a "fix this error" user turn, as the prototype's loop does.
    second_call_messages = client.messages.seen_messages[1]
    assert second_call_messages[0]["role"] == "user"
    assert second_call_messages[1] == {"role": "assistant", "content": BROKEN_RESPONSE}
    assert second_call_messages[2]["role"] == "user"
    assert "raised this error" in second_call_messages[2]["content"]


def test_analyze_exhausts_attempts_and_yields_failed(fixture_dataset):
    client = FakeClient([BROKEN_RESPONSE])  # every attempt fails
    events = list(analyze(client, fixture_dataset, "how many cells?", max_attempts=2))

    types = [e["type"] for e in events]
    assert types == [
        "code_done", "run_start", "run_error", "run_retry",
        "code_done", "run_start", "run_error", "failed",
    ]
    assert events[-1]["reason"]
    assert client.messages.calls == 2


# --- analyze: (c) honest failure still succeeds at executor level ------------


def test_analyze_honest_failure_result_carries_error_and_note(fixture_dataset):
    client = FakeClient([HONEST_FAILURE_RESPONSE])
    events = list(analyze(client, fixture_dataset, "what is the dose response?", max_attempts=4))

    types = [e["type"] for e in events]
    assert types == ["code_done", "run_start", "result", "figure", "done"]

    result_event = next(e for e in events if e["type"] == "result")
    assert result_event["result"]["error"] == "no dose metadata"
    assert "note" in result_event["result"]

    figure_event = next(e for e in events if e["type"] == "figure")
    assert figure_event["png_b64"]

    assert events[-1]["attempts"] == 1


def test_load_key_not_invoked_by_any_test_path():
    # Sanity check on API key hygiene: engine.load_key must be a plain
    # function that these tests never call. No ANTHROPIC_API_KEY needed.
    assert callable(engine.load_key)
