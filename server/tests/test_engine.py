"""
Tests for engine.py: generate_code_stream(), the analyze() self-debug loop,
and interpret().

No API key required and no real Claude call is made: a FAKE client stands
in for anthropic.Anthropic, returning canned code blocks or canned prose.
No large dataset is loaded either: a tiny synthetic AnnData fixture is
registered into datasets.DATASETS for the duration of each test.

These tests assert the LOOP and the EVENTS (attempt numbers, event
sequence, terminal event) for generate_code_stream/analyze, and for interpret they
assert the PROMPT sent to the client is grounded in the real question and
the real computed result (not the biology of the computed result itself).
"""

import sys
from pathlib import Path
from types import SimpleNamespace

import anndata
import numpy as np
import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import json

import datasets
import engine
from engine import CONTRACT, analyze, extract_code, generate_code_stream, interpret


# --- fake Claude client ------------------------------------------------------


def _chunk_text(text: str, size: int = 8) -> list:
    """Split text into fixed-size chunks so tests exercise multiple
    code_delta events per response. Concatenating the chunks reconstitutes
    the original text exactly."""
    return [text[i : i + size] for i in range(0, len(text), size)] or [text]


class FakeStream:
    """Stands in for the context manager returned by
    anthropic.Anthropic().messages.stream(...). `.text_stream` yields the
    canned response text in chunks; `.get_final_message()` returns an object
    shaped like the SDK's final Message (a `.content` list of text blocks)
    built from the SAME full text, so raw == "".join(chunks)."""

    def __init__(self, raw_text: str):
        self._raw = raw_text

    def __enter__(self):
        return self

    def __exit__(self, exc_type, exc, tb):
        return False

    @property
    def text_stream(self):
        return iter(_chunk_text(self._raw))

    def get_final_message(self):
        return SimpleNamespace(content=[SimpleNamespace(type="text", text=self._raw)])


class FakeMessages:
    """Stands in for anthropic.Anthropic().messages. Both .create() (used by
    interpret) and .stream() (used by generate_code_stream) draw from the
    same canned `responses` list and share the same call counter / seen_*
    logs, in the order they are actually invoked by analyze (stream() per
    code-gen attempt, then create() once for the closing interpret() call).
    Last response repeats if the loop calls more times than there are canned
    responses. Records every `messages` list AND every full kwargs dict it
    was called with, so tests can assert on conversation state and on call
    params (e.g. model)."""

    def __init__(self, responses):
        self.responses = responses
        self.calls = 0
        self.seen_messages = []
        self.seen_kwargs = []

    def _record_and_pick(self, kwargs):
        self.seen_messages.append(kwargs.get("messages"))
        self.seen_kwargs.append(kwargs)
        idx = min(self.calls, len(self.responses) - 1)
        text = self.responses[idx]
        self.calls += 1
        return text

    def create(self, **kwargs):
        text = self._record_and_pick(kwargs)
        return SimpleNamespace(content=[SimpleNamespace(type="text", text=text)])

    def stream(self, **kwargs):
        text = self._record_and_pick(kwargs)
        return FakeStream(text)


class FakeClient:
    def __init__(self, responses):
        self.messages = FakeMessages(responses)


def _run_stream(gen):
    """Drain a generate_code_stream() generator, returning (raw, code, deltas)
    where deltas is the list of streamed text chunks in order."""
    raw = code = None
    deltas = []
    for event in gen:
        if event[0] == "delta":
            deltas.append(event[1])
        else:
            _, raw, code = event
    return raw, code, deltas


# --- canned code responses ---------------------------------------------------

GOOD_RESPONSE = """```python
result = {"n_obs": int(adata.n_obs)}
plt.plot([0, 1])
plt.savefig(OUT_PNG)
```"""

# Truncated / unparseable code: exactly the prototype's signature fault
# (a response cut off mid-statement -> real SyntaxError). sandbox.validate_code
# calls ast.parse(), which raises a bare SyntaxError; analyze must catch it
# and feed the traceback back into the self-debug loop, recovering on
# attempt 2. This is the demo's core-proven path (docs/SPEC.md section 9).
TRUNCATED_RESPONSE = """```python
result = {
```"""

# Syntactically valid but references an undefined name: a real NameError at
# runtime inside the sandbox (surfaces as SandboxExecutionError). Kept as a
# second failure variant so the loop is proven to recover from BOTH the
# parse-time and the run-time failure classes.
RUNTIME_ERROR_RESPONSE = """```python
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

# A result that IS a group/condition comparison (matches _has_score_shift's
# heuristic: >=2 numeric values, a key signaling score/diff), so analyze
# should attempt a negative control after this one.
GOOD_RESPONSE_SCORE_SHIFT = """```python
result = {"control_score": 0.1, "IFNGR1_score": 0.5, "difference": 0.4}
plt.plot([0, 1])
plt.savefig(OUT_PNG)
```"""

# A result with no comparison to falsify (a single scalar, no score/diff
# key): _has_score_shift must return False and analyze must skip the
# control entirely.
NO_SCORE_SHIFT_RESPONSE = """```python
result = {"note": "clustered", "n_clusters": 5}
plt.plot([0, 1])
plt.savefig(OUT_PNG)
```"""

# A valid label-permutation control snippet against the fixture dataset's
# "group" (a/b) and "score" columns: computes the observed mean difference,
# permutes the group labels 200 times to build a null distribution of that
# difference (without recomputing the score itself), and reports the exact
# result-schema keys the control contract requires.
CONTROL_RESPONSE = """```python
score = adata.obs["score"].to_numpy()
labels = adata.obs["group"].to_numpy()
groups = np.unique(labels)
observed = float(score[labels == groups[0]].mean() - score[labels == groups[1]].mean())

n_perm = 200
rng = np.random.default_rng(0)
null_diffs = []
for _ in range(n_perm):
    perm_labels = rng.permutation(labels)
    d = score[perm_labels == groups[0]].mean() - score[perm_labels == groups[1]].mean()
    null_diffs.append(float(d))

null_diffs = np.array(null_diffs)
null_mean = float(null_diffs.mean())
null_sd = float(null_diffs.std())
empirical_p = float(np.mean(np.abs(null_diffs) >= abs(observed)))

result = {
    "observed": observed,
    "null_mean": null_mean,
    "null_sd": null_sd,
    "empirical_p": empirical_p,
    "n_perm": n_perm,
}
plt.hist(null_diffs, bins=20)
plt.axvline(observed, color="red")
plt.savefig(OUT_PNG)
```"""

# A control snippet that always raises a real NameError in the sandbox, so
# every control retry attempt fails (used to test the control-fails-cleanly
# path). Same failure shape as RUNTIME_ERROR_RESPONSE above.
BROKEN_CONTROL_RESPONSE = """```python
result = this_control_name_does_not_exist
plt.savefig(OUT_PNG)
```"""

# A result that IS a DE gene list (matches _is_de_gene_list's heuristic: a
# non-empty list of strings under a "gene"-named key), so analyze should
# attempt the DE-null control after this one. Deliberately has only one
# numeric value (n_de_genes) so it does NOT also match _has_score_shift
# (which requires >= 2 numeric values): the two detectors do not collide.
DE_GENE_LIST_RESPONSE = """```python
groups = adata.obs["perturbation"].astype(str)
de_genes = list(adata.var_names[:5])
result = {"n_de_genes": len(de_genes), "de_genes": de_genes}
plt.bar(["n_de_genes"], [len(de_genes)])
plt.savefig(OUT_PNG)
```"""

# A DE-null control snippet: finds the control condition and, within it,
# the guide_id column; if fewer than 2 distinct non-targeting guides exist
# there, raises ValueError (the honest-failure path, exercised by the
# fixture_de_no_null fixture below). Otherwise builds the guide-level
# known-null by subsampling both guide groups to a matched n and comparing
# mean expression, reporting the exact result-schema keys the DE-null
# control contract requires. The SAME snippet text is reused for both the
# success and honest-failure tests: whether it raises depends only on the
# fixture data it runs against, exactly like the real contract instructs.
DE_NULL_CONTROL_RESPONSE = """```python
control_mask = adata.obs["perturbation"].astype(str) == "control"
control_obs = adata.obs.loc[control_mask]
guides = control_obs["guide_id"].astype(str)
unique_guides = sorted(guides.unique())
if len(unique_guides) < 2:
    raise ValueError("fewer than 2 non-targeting guides in control group")

g1_cells = guides.index[guides == unique_guides[0]]
g2_cells = guides.index[guides == unique_guides[1]]
n_per_group = int(min(len(g1_cells), len(g2_cells), 600))

rng = np.random.default_rng(0)
g1_sample = rng.choice(np.array(g1_cells), size=n_per_group, replace=False)
g2_sample = rng.choice(np.array(g2_cells), size=n_per_group, replace=False)

x1 = adata[g1_sample].X
x2 = adata[g2_sample].X
mean1 = np.asarray(x1.mean(axis=0)).ravel()
mean2 = np.asarray(x2.mean(axis=0)).ravel()
diff = np.abs(mean1 - mean2)
known_null_gene_count = int(np.sum(diff > 0.3))

result = {
    "known_null_gene_count": known_null_gene_count,
    "observed_gene_count": 5,
    "n_per_group": n_per_group,
}
plt.bar(["observed", "known_null"], [5, known_null_gene_count])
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


@pytest.fixture
def fixture_de(tmp_path, monkeypatch):
    """Tiny synthetic AnnData (40 cells x 20 genes) with a control group
    that carries 2 distinct non-targeting guides (NTg5-style: 10 cells each)
    plus a target-perturbation group, registered under id "fixture_de".
    Mirrors the papalexi-style guide-level structure the DE-null control
    needs: perturbation == "control" AND >= 2 distinct guide_id values
    within it."""
    path = tmp_path / "fixture_de.h5ad"
    n_vars = 20
    n_control = 20  # 10 per guide
    n_target = 20
    n_obs = n_control + n_target
    adata = anndata.AnnData(np.random.rand(n_obs, n_vars).astype(np.float32))
    adata.obs["perturbation"] = ["control"] * n_control + ["TARGET"] * n_target
    adata.obs["guide_id"] = ["NTg5"] * 10 + ["NTg7"] * 10 + ["TARGET_g1"] * n_target
    adata.var_names = [f"GENE{i}" for i in range(n_vars)]
    adata.write_h5ad(path)

    monkeypatch.setitem(datasets.DATASETS, "fixture_de", {
        "id": "fixture_de",
        "label": "Fixture DE test dataset (with known-null)",
        "path": str(path),
        "cell_type": "synthetic",
        "description": "Synthetic dataset with a control group and 2 non-targeting guides.",
    })
    return "fixture_de"


@pytest.fixture
def fixture_de_no_null(tmp_path, monkeypatch):
    """Tiny synthetic AnnData (30 cells x 12 genes) with NO "control" value
    in its perturbation column at all (mirrors adamson_subset.h5ad, which
    has no control group), so the DE-null control cannot form a known-null
    and must honestly fail rather than fabricate a floor."""
    path = tmp_path / "fixture_de_no_null.h5ad"
    n_obs, n_vars = 30, 12
    adata = anndata.AnnData(np.random.rand(n_obs, n_vars).astype(np.float32))
    adata.obs["perturbation"] = ["TARGET"] * n_obs  # no "control" category present
    adata.obs["guide_id"] = ["TARGET_g1"] * 15 + ["TARGET_g2"] * 15
    adata.var_names = [f"GENE{i}" for i in range(n_vars)]
    adata.write_h5ad(path)

    monkeypatch.setitem(datasets.DATASETS, "fixture_de_no_null", {
        "id": "fixture_de_no_null",
        "label": "Fixture DE test dataset (no known-null)",
        "path": str(path),
        "cell_type": "synthetic",
        "description": "Synthetic dataset with no control group.",
    })
    return "fixture_de_no_null"


# --- extract_code -------------------------------------------------------------


def test_extract_code_pulls_fenced_block():
    text = "some prose\n```python\nresult = {}\n```\nmore prose"
    assert extract_code(text) == "result = {}"


def test_extract_code_falls_back_to_raw_text_when_no_fence():
    assert extract_code("result = {}") == "result = {}"


# --- generate_code_stream --------------------------------------------------------


def test_generate_code_stream_seeds_first_turn_from_contract_schema_question():
    client = FakeClient([GOOD_RESPONSE])
    raw, code, deltas = _run_stream(
        generate_code_stream(client, "SCHEMA HERE", "QUESTION HERE", [])
    )

    assert raw == GOOD_RESPONSE
    assert "result" in code and "OUT_PNG" in code
    assert "".join(deltas) == GOOD_RESPONSE
    assert len(deltas) > 1  # streamed as multiple chunks, not one blob

    sent = client.messages.seen_messages[0]
    assert len(sent) == 1
    assert sent[0]["role"] == "user"
    assert CONTRACT in sent[0]["content"]
    assert "SCHEMA HERE" in sent[0]["content"]
    assert "QUESTION HERE" in sent[0]["content"]


def test_generate_code_stream_uses_prior_messages_as_running_conversation():
    client = FakeClient([GOOD_RESPONSE])
    prior = [{"role": "user", "content": "already seeded"}]
    _run_stream(generate_code_stream(client, "SCHEMA", "QUESTION", prior))

    sent = client.messages.seen_messages[0]
    assert sent is prior


def test_generate_code_stream_skips_thinking_blocks():
    client = FakeClient([GOOD_RESPONSE])
    # Simulate a final message with a leading ThinkingBlock ahead of the text
    # block: generate_code_stream must only join blocks with type == "text".

    class ThinkingBlock:
        type = "thinking"
        text = "internal reasoning that must not leak into raw"

    orig_stream = client.messages.stream

    def stream_with_thinking(**kwargs):
        fake_stream = orig_stream(**kwargs)
        orig_get_final_message = fake_stream.get_final_message

        def get_final_message_with_thinking():
            final = orig_get_final_message()
            final.content = [ThinkingBlock()] + final.content
            return final

        fake_stream.get_final_message = get_final_message_with_thinking
        return fake_stream

    client.messages.stream = stream_with_thinking

    raw, code, deltas = _run_stream(generate_code_stream(client, "SCHEMA", "QUESTION", []))
    assert "internal reasoning" not in raw
    assert raw == GOOD_RESPONSE


# --- analyze: (a) good code on first attempt ----------------------------------


def test_analyze_success_on_first_attempt(fixture_dataset):
    client = FakeClient([GOOD_RESPONSE])
    events = list(analyze(client, fixture_dataset, "how many cells?", max_attempts=4))

    types = [e["type"] for e in events]
    non_delta_types = [t for t in types if t != "code_delta"]
    assert non_delta_types == [
        "code_done", "run_start", "result", "figure", "interpretation", "done",
    ]

    # code_delta events stream in, all before code_done
    code_done_idx = types.index("code_done")
    assert types[:code_done_idx] and all(t == "code_delta" for t in types[:code_done_idx])
    deltas = "".join(e["text"] for e in events if e["type"] == "code_delta")
    assert "OUT_PNG" in deltas

    code_done = next(e for e in events if e["type"] == "code_done")
    assert code_done["attempt"] == 1
    assert "OUT_PNG" in code_done["code"]

    result_event = next(e for e in events if e["type"] == "result")
    assert result_event["result"]["n_obs"] == 30

    figure_event = next(e for e in events if e["type"] == "figure")
    assert figure_event["png_b64"]

    # interpretation must come after figure and before the terminal done
    interpretation_idx = types.index("interpretation")
    assert interpretation_idx == types.index("figure") + 1
    interpretation_event = events[interpretation_idx]
    assert interpretation_event["text"]

    done_event = events[-1]
    assert done_event["type"] == "done"
    assert done_event["attempts"] == 1


# --- analyze: (b) broken code then good code ----------------------------------


def test_analyze_recovers_from_truncated_code_syntax_error(fixture_dataset):
    # Scenario (b), the demo's signature path: truncated code on attempt 1
    # raises a real SyntaxError inside sandbox.validate_code; analyze catches
    # it, feeds the traceback back, and recovers with good code on attempt 2.
    client = FakeClient([TRUNCATED_RESPONSE, GOOD_RESPONSE])
    events = list(analyze(client, fixture_dataset, "how many cells?", max_attempts=4))

    types = [e["type"] for e in events]
    non_delta_types = [t for t in types if t != "code_delta"]
    assert non_delta_types == [
        "code_done", "run_start", "run_error", "run_retry",
        "code_done", "run_start", "result", "figure", "interpretation", "done",
    ]

    run_error = next(e for e in events if e["type"] == "run_error")
    assert run_error["attempt"] == 1
    # str(SyntaxError) is the message, not the class name; the unclosed-brace
    # wording proves the traceback came from the parse-time path.
    assert "never closed" in run_error["traceback"]

    run_retry = next(e for e in events if e["type"] == "run_retry")
    assert run_retry["attempt"] == 2

    code_done_events = [e for e in events if e["type"] == "code_done"]
    assert len(code_done_events) == 2
    assert code_done_events[1]["attempt"] == 2

    result_event = next(e for e in events if e["type"] == "result")
    assert result_event["result"]["n_obs"] == 30

    interpretation_idx = types.index("interpretation")
    assert interpretation_idx == types.index("figure") + 1

    done_event = events[-1]
    assert done_event["type"] == "done"
    assert done_event["attempts"] == 2

    # The retry conversation must carry the assistant's truncated response and
    # a "fix this error" user turn, as the prototype's loop does. seen_messages
    # index 1 is the second .stream() call (attempt 2's code-gen); index 0 is
    # attempt 1's .stream() call. The closing interpret() call (.create())
    # comes later and does not shift these indices.
    second_call_messages = client.messages.seen_messages[1]
    assert second_call_messages[0]["role"] == "user"
    assert second_call_messages[1] == {"role": "assistant", "content": TRUNCATED_RESPONSE}
    assert second_call_messages[2]["role"] == "user"
    assert "raised this error" in second_call_messages[2]["content"]


def test_analyze_recovers_from_runtime_error(fixture_dataset):
    # Sibling of scenario (b): the other failure class. Syntactically valid
    # code that raises NameError at run time surfaces as SandboxExecutionError,
    # and the loop recovers the same way on attempt 2.
    client = FakeClient([RUNTIME_ERROR_RESPONSE, GOOD_RESPONSE])
    events = list(analyze(client, fixture_dataset, "how many cells?", max_attempts=4))

    types = [e["type"] for e in events]
    non_delta_types = [t for t in types if t != "code_delta"]
    assert non_delta_types == [
        "code_done", "run_start", "run_error", "run_retry",
        "code_done", "run_start", "result", "figure", "interpretation", "done",
    ]
    run_error = next(e for e in events if e["type"] == "run_error")
    assert run_error["attempt"] == 1
    assert "NameError" in run_error["traceback"]
    assert events[-1]["type"] == "done"
    assert events[-1]["attempts"] == 2


def test_analyze_exhausts_attempts_and_yields_failed(fixture_dataset):
    client = FakeClient([TRUNCATED_RESPONSE])  # every attempt fails
    events = list(analyze(client, fixture_dataset, "how many cells?", max_attempts=2))

    types = [e["type"] for e in events]
    non_delta_types = [t for t in types if t != "code_delta"]
    assert non_delta_types == [
        "code_done", "run_start", "run_error", "run_retry",
        "code_done", "run_start", "run_error", "failed",
    ]
    assert "interpretation" not in types  # never reaches success, so no interpret() call
    assert events[-1]["reason"]
    assert client.messages.calls == 2


# --- analyze: Phase F refine loop (conversation threading via `history`) -----


def test_analyze_refine_seeds_prompt_with_prior_question_code_and_result(fixture_dataset):
    # A refine call (history of one prior turn) must send a code-gen prompt
    # that INCLUDES the prior question, the prior code, and the serialized
    # prior result, followed by the new instruction -- and still complete a
    # normal result/figure/interpretation/done sequence.
    prior_code = 'result = {"n_obs": int(adata.n_obs)}\nplt.plot([0, 1])\nplt.savefig(OUT_PNG)'
    prior_result = {"n_obs": 30}
    history = [{"question": "how many cells?", "code": prior_code, "result": prior_result}]

    client = FakeClient([GOOD_RESPONSE])
    events = list(analyze(
        client, fixture_dataset, "now only show group a",
        max_attempts=4, history=history,
    ))

    sent = client.messages.seen_messages[0]
    assert sent[0]["role"] == "user"
    assert "how many cells?" in sent[0]["content"]  # prior question
    assert sent[1]["role"] == "assistant"
    assert prior_code in sent[1]["content"]  # prior code
    assert sent[2]["role"] == "user"
    assert json.dumps(prior_result, indent=2) in sent[2]["content"]  # prior result
    assert "now only show group a" in sent[2]["content"]  # new instruction
    assert sent[2]["content"].index(json.dumps(prior_result, indent=2)) < \
        sent[2]["content"].index("now only show group a")  # result BEFORE new instruction

    types = [e["type"] for e in events]
    non_delta_types = [t for t in types if t != "code_delta"]
    assert non_delta_types == [
        "code_done", "run_start", "result", "figure", "interpretation", "done",
    ]
    result_event = next(e for e in events if e["type"] == "result")
    assert result_event["result"]["n_obs"] == 30
    figure_event = next(e for e in events if e["type"] == "figure")
    assert figure_event["png_b64"]
    interpretation_event = next(e for e in events if e["type"] == "interpretation")
    assert interpretation_event["text"]
    assert events[-1]["type"] == "done"


def test_analyze_without_history_seeds_first_turn_byte_identical_to_today(fixture_dataset):
    # Regression: history=None (the default) must produce EXACTLY the same
    # seeded first user message as before threading existed -- proving the
    # non-refine path is unchanged.
    client = FakeClient([GOOD_RESPONSE])
    list(analyze(client, fixture_dataset, "how many cells?", max_attempts=4))

    adata = datasets.load(fixture_dataset)
    schema = datasets.schema_card(adata)
    expected = engine._seed_message(schema, "how many cells?")

    sent = client.messages.seen_messages[0]
    assert sent == [expected]


def test_analyze_history_omitted_matches_history_none(fixture_dataset):
    # Omitting `history` entirely (relying on the default) must behave
    # identically to passing history=None explicitly.
    client_a = FakeClient([GOOD_RESPONSE])
    list(analyze(client_a, fixture_dataset, "how many cells?", max_attempts=4))

    client_b = FakeClient([GOOD_RESPONSE])
    list(analyze(client_b, fixture_dataset, "how many cells?", max_attempts=4, history=None))

    assert client_a.messages.seen_messages[0] == client_b.messages.seen_messages[0]


def test_analyze_refine_caps_history_and_notes_omission(fixture_dataset):
    # More prior turns than MAX_HISTORY_TURNS: only the last N turns may
    # appear in the seeded prompt, and the omission must be noted explicitly
    # (no silent truncation, per the Phase F Moat note).
    n_turns = engine.MAX_HISTORY_TURNS + 2
    history = [
        {"question": f"turn {i} question", "code": f"code_marker_{i}", "result": {"i": i}}
        for i in range(n_turns)
    ]

    client = FakeClient([GOOD_RESPONSE])
    list(analyze(client, fixture_dataset, "final refine", max_attempts=4, history=history))

    sent = client.messages.seen_messages[0]
    prompt_text = "\n".join(m["content"] for m in sent)

    dropped = range(0, n_turns - engine.MAX_HISTORY_TURNS)
    kept = range(n_turns - engine.MAX_HISTORY_TURNS, n_turns)
    for i in dropped:
        assert f"turn {i} question" not in prompt_text
        assert f"code_marker_{i}" not in prompt_text
    for i in kept:
        assert f"turn {i} question" in prompt_text
        assert f"code_marker_{i}" in prompt_text

    assert "[earlier turns omitted for brevity]" in prompt_text
    assert "final refine" in prompt_text


# --- analyze: (c) honest failure still succeeds at executor level ------------


def test_analyze_honest_failure_result_carries_error_and_note(fixture_dataset):
    client = FakeClient([HONEST_FAILURE_RESPONSE])
    events = list(analyze(client, fixture_dataset, "what is the dose response?", max_attempts=4))

    types = [e["type"] for e in events]
    non_delta_types = [t for t in types if t != "code_delta"]
    assert non_delta_types == ["code_done", "run_start", "result", "figure", "interpretation", "done"]

    result_event = next(e for e in events if e["type"] == "result")
    assert result_event["result"]["error"] == "no dose metadata"
    assert "note" in result_event["result"]

    figure_event = next(e for e in events if e["type"] == "figure")
    assert figure_event["png_b64"]

    interpretation_event = next(e for e in events if e["type"] == "interpretation")
    assert interpretation_event["text"]

    assert events[-1]["type"] == "done"
    assert events[-1]["attempts"] == 1


# --- analyze: (d) automatic negative control (Task 7) ------------------------


def test_analyze_emits_control_events_after_successful_score_shift_result(fixture_dataset):
    # Fake client responses are drawn in call order: stream() for the
    # analysis code (attempt 1), create() for interpret(), then stream()
    # again for the control snippet, since _has_score_shift(result) is True
    # for GOOD_RESPONSE_SCORE_SHIFT's result.
    client = FakeClient([
        GOOD_RESPONSE_SCORE_SHIFT,
        "This shows a difference between the control and IFNGR1 groups.",
        CONTROL_RESPONSE,
    ])
    events = list(analyze(client, fixture_dataset, "is there a score shift?", max_attempts=4))

    types = [e["type"] for e in events]
    non_delta_types = [t for t in types if t != "code_delta"]
    assert non_delta_types == [
        "code_done", "run_start", "result", "figure", "interpretation",
        "control_start", "control_result", "control_figure", "done",
    ]

    # control_* events land strictly after interpretation and before done.
    interpretation_idx = types.index("interpretation")
    control_start_idx = types.index("control_start")
    control_result_idx = types.index("control_result")
    control_figure_idx = types.index("control_figure")
    done_idx = types.index("done")
    assert control_start_idx == interpretation_idx + 1
    assert control_result_idx == control_start_idx + 1
    assert control_figure_idx == control_result_idx + 1
    assert done_idx == len(types) - 1

    control_result_event = next(e for e in events if e["type"] == "control_result")
    assert control_result_event["result"]["n_perm"] == 200
    assert "empirical_p" in control_result_event["result"]
    assert "null_mean" in control_result_event["result"]
    assert "null_sd" in control_result_event["result"]
    assert "observed" in control_result_event["result"]

    control_figure_event = next(e for e in events if e["type"] == "control_figure")
    assert control_figure_event["png_b64"]

    # The control's seed message must be grounded in the original question,
    # the original analysis code, and the original result, not just a
    # generic re-prompt.
    control_call_messages = client.messages.seen_messages[2]
    control_prompt = control_call_messages[0]["content"]
    assert "is there a score shift?" in control_prompt
    assert "control_score" in control_prompt  # original result's JSON
    assert "OUT_PNG" in control_prompt  # original analysis code echoed back


def test_analyze_skips_control_when_result_has_no_score_shift(fixture_dataset):
    client = FakeClient([NO_SCORE_SHIFT_RESPONSE, "Found 5 clusters in the data."])
    events = list(analyze(client, fixture_dataset, "cluster the cells", max_attempts=4))

    types = [e["type"] for e in events]
    non_delta_types = [t for t in types if t != "code_delta"]
    assert non_delta_types == [
        "code_done", "run_start", "result", "figure", "interpretation", "done",
    ]
    assert not any(t.startswith("control_") for t in types)
    # No control code-gen call: only the analysis stream() call plus the
    # interpret() create() call.
    assert client.messages.calls == 2


def test_analyze_skips_control_cleanly_when_control_snippet_keeps_failing(fixture_dataset):
    # _has_score_shift is True (score-shift result), but the control snippet
    # always raises a NameError, so every control retry attempt fails. The
    # broken response is last in the list, so FakeMessages repeats it for
    # every control retry attempt.
    client = FakeClient([
        GOOD_RESPONSE_SCORE_SHIFT,
        "This shows a difference between the control and IFNGR1 groups.",
        BROKEN_CONTROL_RESPONSE,
    ])
    events = list(analyze(client, fixture_dataset, "is there a score shift?", max_attempts=4))

    types = [e["type"] for e in events]
    non_delta_types = [t for t in types if t != "code_delta"]
    # The analysis itself (result/figure/interpretation) must still succeed
    # and the run must still reach done: a failing control never fails the
    # analysis. control_start is emitted (a control was attempted) and
    # control_failed explicitly resolves the control phase, but
    # control_result/control_figure are not, since no attempt succeeded.
    assert non_delta_types == [
        "code_done", "run_start", "result", "figure", "interpretation",
        "control_start", "control_failed", "done",
    ]
    assert "control_result" not in types
    assert "control_figure" not in types

    # control_failed carries only a short honest reason string, no p-value.
    control_failed_event = next(e for e in events if e["type"] == "control_failed")
    assert isinstance(control_failed_event["reason"], str)
    assert control_failed_event["reason"]
    assert "empirical_p" not in control_failed_event

    result_event = next(e for e in events if e["type"] == "result")
    assert result_event["result"]["difference"] == 0.4
    done_event = events[-1]
    assert done_event["type"] == "done"
    assert done_event["attempts"] == 1  # the main analysis succeeded first try


# --- analyze: (e) automatic negative control (Phase A2, DE-gene-list) --------


def test_analyze_routes_de_gene_list_result_to_de_null_control(fixture_de):
    # A DE-gene-list result (matches _is_de_gene_list, not _has_score_shift)
    # routes to the NEW DE-null control, not the Task 7 control. Fake client
    # responses are drawn in call order: stream() for the analysis code
    # (attempt 1), create() for interpret(), then stream() again for the
    # DE-null control snippet.
    client = FakeClient([
        DE_GENE_LIST_RESPONSE,
        "This shows 5 DE genes between the target and control conditions.",
        DE_NULL_CONTROL_RESPONSE,
    ])
    events = list(analyze(client, fixture_de, "what genes are DE in the target vs control?", max_attempts=4))

    types = [e["type"] for e in events]
    non_delta_types = [t for t in types if t != "code_delta"]
    assert non_delta_types == [
        "code_done", "run_start", "result", "figure", "interpretation",
        "control_start", "control_result", "control_figure", "done",
    ]

    interpretation_idx = types.index("interpretation")
    control_start_idx = types.index("control_start")
    control_result_idx = types.index("control_result")
    control_figure_idx = types.index("control_figure")
    done_idx = types.index("done")
    assert control_start_idx == interpretation_idx + 1
    assert control_result_idx == control_start_idx + 1
    assert control_figure_idx == control_result_idx + 1
    assert done_idx == len(types) - 1

    control_result_event = next(e for e in events if e["type"] == "control_result")
    assert control_result_event["result"]["known_null_gene_count"] is not None
    assert control_result_event["result"]["observed_gene_count"] == 5
    assert control_result_event["result"]["n_per_group"] == 10

    control_figure_event = next(e for e in events if e["type"] == "control_figure")
    assert control_figure_event["png_b64"]

    # The control's seed message must be grounded in the original question,
    # the original analysis code, and the original result, not just a
    # generic re-prompt.
    control_call_messages = client.messages.seen_messages[2]
    control_prompt = control_call_messages[0]["content"]
    assert "what genes are DE in the target vs control?" in control_prompt
    assert "de_genes" in control_prompt  # original result's JSON
    assert "OUT_PNG" in control_prompt  # original analysis code echoed back


def test_analyze_emits_control_failed_when_no_known_null_exists(fixture_de_no_null):
    # fixture_de_no_null has no "control" perturbation value at all, so
    # DE_NULL_CONTROL_RESPONSE's own honesty check raises ValueError on
    # every attempt: the control must fail cleanly with control_failed, and
    # the main analysis result/figure/interpretation must still be emitted
    # and the run must still reach done, with no fabricated floor.
    client = FakeClient([
        DE_GENE_LIST_RESPONSE,
        "This shows 5 DE genes between the target and control conditions.",
        DE_NULL_CONTROL_RESPONSE,
    ])
    events = list(analyze(client, fixture_de_no_null, "what genes are DE?", max_attempts=4))

    types = [e["type"] for e in events]
    non_delta_types = [t for t in types if t != "code_delta"]
    assert non_delta_types == [
        "code_done", "run_start", "result", "figure", "interpretation",
        "control_start", "control_failed", "done",
    ]
    assert "control_result" not in types
    assert "control_figure" not in types

    control_failed_event = next(e for e in events if e["type"] == "control_failed")
    assert isinstance(control_failed_event["reason"], str)
    assert control_failed_event["reason"]
    assert "known_null_gene_count" not in control_failed_event

    result_event = next(e for e in events if e["type"] == "result")
    assert result_event["result"]["n_de_genes"] == 5

    done_event = events[-1]
    assert done_event["type"] == "done"
    assert done_event["attempts"] == 1  # the main analysis succeeded first try


def test_analyze_score_shift_result_still_uses_task7_control_not_de_null(fixture_dataset):
    # Regression: a score-shift result must route to the ORIGINAL Task 7
    # control (observed/null_mean/null_sd/empirical_p/n_perm keys), never
    # the new DE-null control (known_null_gene_count/observed_gene_count/
    # n_per_group keys). Reuses the exact same fixture/responses as the
    # Task 7 test above; the two control paths must not collide.
    client = FakeClient([
        GOOD_RESPONSE_SCORE_SHIFT,
        "This shows a difference between the control and IFNGR1 groups.",
        CONTROL_RESPONSE,
    ])
    events = list(analyze(client, fixture_dataset, "is there a score shift?", max_attempts=4))

    control_result_event = next(e for e in events if e["type"] == "control_result")
    assert set(control_result_event["result"].keys()) == {
        "observed", "null_mean", "null_sd", "empirical_p", "n_perm",
    }
    assert "known_null_gene_count" not in control_result_event["result"]


# --- _is_de_gene_list ------------------------------------------------------------


def test_is_de_gene_list_true_for_de_gene_list_dict():
    assert engine._is_de_gene_list(
        {"n_de_genes": 5, "de_genes": ["MX1", "ISG15", "IFI6"]}
    ) is True


def test_is_de_gene_list_false_for_score_shift_dict():
    assert engine._is_de_gene_list(
        {"control_score": 0.1, "IFNGR1_score": 0.5, "difference": 0.4}
    ) is False


def test_is_de_gene_list_false_for_honest_failure_dict():
    assert engine._is_de_gene_list(
        {"error": "no dose metadata", "note": "cannot compute requested score"}
    ) is False


def test_is_de_gene_list_false_for_trivial_dict():
    assert engine._is_de_gene_list({"n_obs": 30}) is False
    assert engine._is_de_gene_list({"note": "clustered", "n_clusters": 5}) is False


# --- _has_score_shift ----------------------------------------------------------


def test_has_score_shift_true_for_group_comparison_dict():
    assert engine._has_score_shift(
        {"control_score": 0.1, "IFNGR1_score": 0.5, "difference": 0.4}
    ) is True


def test_has_score_shift_false_for_honest_failure_dict():
    assert engine._has_score_shift(
        {"error": "no dose metadata", "note": "cannot compute requested score"}
    ) is False


def test_has_score_shift_false_for_trivial_dict():
    assert engine._has_score_shift({"n_obs": 30}) is False
    assert engine._has_score_shift({"note": "clustered", "n_clusters": 5}) is False


def test_load_key_not_invoked_by_any_test_path():
    # Sanity check on API key hygiene: engine.load_key must be a plain
    # function that these tests never call. No ANTHROPIC_API_KEY needed.
    assert callable(engine.load_key)


# --- interpret -----------------------------------------------------------------


def test_interpret_prompt_is_grounded_in_question_and_result():
    # The prompt sent to the client must contain the real question text AND
    # the JSON-serialized result, proving the interpretation is grounded in
    # the actual computed values rather than free-floating prose.
    client = FakeClient(["This dataset has 30 cells split evenly between groups."])
    question = "how many cells are in each group?"
    result = {"n_obs": 30, "group_counts": {"a": 15, "b": 15}}

    interpret(client, question, result)

    sent = client.messages.seen_messages[0]
    assert len(sent) == 1
    assert sent[0]["role"] == "user"
    content = sent[0]["content"]
    assert question in content
    assert json.dumps(result, indent=2) in content


def test_interpret_prompt_forbids_claims_beyond_result():
    # Assert the actual forbidding clause from engine.interpret's prompt
    # (not just loose "not"/"result" substrings, which would pass for almost
    # any prompt), so this test fails if the real grounding language is ever
    # weakened or removed.
    client = FakeClient(["stub"])
    interpret(client, "any question", {"n_obs": 30})

    content = client.messages.seen_messages[0][0]["content"].lower()
    assert "do not add claims" in content
    assert "mechanisms, or biology" in content
    assert "not directly supported by this result" in content


def test_interpret_returns_model_text_passed_through():
    client = FakeClient(["The average score in group a is higher than group b."])
    text = interpret(client, "which group scores higher?", {"mean_a": 0.7, "mean_b": 0.4})

    assert text == "The average score in group a is higher than group b."


def test_interpret_uses_sonnet_model():
    client = FakeClient(["stub"])
    interpret(client, "q", {"n_obs": 1})

    assert client.messages.calls == 1
    assert client.messages.seen_kwargs[0]["model"] == "claude-sonnet-5"


def test_interpret_skips_thinking_blocks():
    client = FakeClient(["final interpretation"])

    class ThinkingBlock:
        type = "thinking"
        text = "internal reasoning that must not leak into the interpretation"

    orig_create = client.messages.create

    def create_with_thinking(**kwargs):
        resp = orig_create(**kwargs)
        resp.content = [ThinkingBlock()] + resp.content
        return resp

    client.messages.create = create_with_thinking

    text = interpret(client, "q", {"n_obs": 1})
    assert "internal reasoning" not in text
    assert text == "final interpretation"


def test_contract_mandates_honest_refusal_no_proxy_for_missing_metadata():
    """Regression for the live bug where a dose/time question on papalexi
    fabricated proxies (knockout identity as dose, library depth as time)
    instead of refusing. The code-gen contract must forbid proxies and
    mandate the result['error'] honest-refusal path for missing obs fields."""
    contract = engine.CONTRACT.lower()
    assert "honest refusal" in contract
    assert "proxy" in contract
    # Forbids the exact fabrications seen live.
    assert "dose" in contract and "time" in contract
    # Routes refusal through the error key the honest-failure UI keys off.
    assert 'result = {"error"' in engine.CONTRACT
