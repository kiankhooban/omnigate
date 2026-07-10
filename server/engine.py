"""
OmniGate engine: Claude writes Scanpy code, we EXECUTE it in the sandbox
(server/sandbox.py) against a real dataset (server/datasets.py), and on a
runtime error the traceback is fed back to Claude so it can fix its own
code (agentic self-debug loop).

CONTRACT, extract_code, and load_key are ported verbatim from
reference/omnigate_prototype.py: same text, same logic. generate_code_stream
and analyze are new: analyze mirrors the prototype's main() retry loop but
yields structured events instead of printing (including code_delta tokens
streamed live from generate_code_stream), and calls
sandbox.run_in_subprocess (an isolated child process) instead of the
prototype's in-process exec().

Compute-not-generate: analyze() never fabricates a result. Every `result`
and `figure_png_b64` it yields came out of run_in_subprocess, i.e. from
code that actually executed against the real data. interpret() is the one
place model prose appears in a result: it is instructed to describe only
what is already in the computed `result` dict, never to add numbers,
mechanisms, or biology beyond it.
"""

import json
import os
import re

import datasets
import sandbox
from sandbox import SandboxExecutionError, SandboxTimeoutError, UnsafeCodeError

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
REPO_ROOT = os.path.dirname(SCRIPT_DIR)
MODEL = "claude-opus-4-8"
INTERPRET_MODEL = "claude-sonnet-5"
MAX_TOKENS = 6000

# Phase F refine loop: cap threaded conversation history to the last N prior
# turns so the code-gen prompt stays bounded. Older turns are never silently
# dropped: _threaded_seed_messages appends an explicit omission note when
# the cap trims history (Moat note: no silent truncation).
MAX_HISTORY_TURNS = 4


def load_key() -> str:
    """Read ANTHROPIC_API_KEY from .env without ever printing it. Ported
    verbatim from the prototype. Must never be called at import time or in
    tests: tests use a fake client, so no key is read."""
    env_path = os.path.join(REPO_ROOT, ".env")
    if os.environ.get("ANTHROPIC_API_KEY"):
        return os.environ["ANTHROPIC_API_KEY"]
    with open(env_path) as f:
        for line in f:
            if line.startswith("ANTHROPIC_API_KEY="):
                return line.split("=", 1)[1].strip()
    raise SystemExit("No ANTHROPIC_API_KEY in environment or .env")


CONTRACT = """You are a bioinformatics coding agent inside a running Python process.

An AnnData object named `adata` is ALREADY LOADED in your namespace. These
names are available: adata, sc (scanpy), np, pd, plt (matplotlib.pyplot).

Write Python code that answers the user's question by COMPUTING on `adata`.
Hard requirements:
- Assign a JSON-serializable dict to a variable named `result` with the key
  findings (numbers, per-group values, the answer to the question).
- Produce ONE matplotlib figure and save it with plt.savefig(OUT_PNG, dpi=110,
  bbox_inches='tight'). OUT_PNG is a string already in your namespace.
- Use ONLY scanpy/numpy/pandas/matplotlib. Do NOT import os, sys, subprocess,
  requests, pathlib, or open files. No network, no filesystem except savefig.
- The data may already be normalized; check adata.X.max() before deciding to
  normalize_total/log1p. Do not assume raw counts.
- HONEST REFUSAL (critical, do not violate): if answering the question requires
  information this dataset does not contain, you MUST refuse rather than
  fabricate. Specifically, if the question depends on an obs field that is NOT
  present in adata.obs (for example a dose, concentration, timepoint, time
  course, batch, donor, or a condition the columns do not have), do NOT invent,
  approximate, bin, or substitute a proxy for it. Do NOT use perturbation or
  knockout identity as "dose", do NOT use library depth or total counts as
  "time", do NOT treat clusters as "timepoints", and do NOT relabel any existing
  column as the missing one. Inspect adata.obs.columns first; if the required
  field is absent, set result = {"error": "<exact metadata that is missing, e.g.
  no dose or timepoint column in adata.obs>", "note": "<one sentence: why this
  dataset cannot answer the question, and what obs fields it DOES contain>"} and
  draw ONE clearly labeled panel (plain text on the axes, e.g. "cannot compute:
  no dose/time metadata in this dataset") saved to OUT_PNG. Never present a proxy
  or surrogate analysis as if it answered the question.
- Missing GENES are different from missing METADATA: if only some genes are
  absent, filter to the genes present in adata.var_names and proceed normally.
  Only a missing obs COLUMN triggers the refusal rule above.
- Return ONLY a single Python code block, no prose."""


def extract_code(text: str) -> str:
    m = re.search(r"```(?:python)?\s*(.*?)```", text, re.DOTALL)
    return (m.group(1) if m else text).strip()


CONTROL_CONTRACT = """You are a bioinformatics coding agent inside a running Python process. You
already computed an analysis result on this dataset; your job now is to try
to FALSIFY it with a negative control, not to confirm it.

An AnnData object named `adata` is ALREADY LOADED in your namespace, the
SAME dataset the original analysis used. These names are available: adata,
sc (scanpy), np, pd, plt (matplotlib.pyplot). This is a FRESH process: none
of the original analysis's variables are in memory, so recompute anything
you need from `adata`.

You are given the ORIGINAL QUESTION, the ORIGINAL ANALYSIS CODE that ran,
and the ORIGINAL RESULT it produced (a claimed numeric difference between
two groups/conditions).

Write a LABEL-PERMUTATION NEGATIVE CONTROL:
- Recompute the same per-cell score the original analysis used, and
  identify the group/condition label column it compared.
- Compute the OBSERVED difference between the two groups (same definition
  the original result used, e.g. mean of group A minus mean of group B).
- Permute the group/condition label vector n_perm = 200 times. For EACH
  permutation, only reshuffle which cells are labeled which group, then
  recompute the mean difference of the ALREADY-COMPUTED per-cell score
  between the two shuffled groups. Do NOT recompute the underlying score
  inside the loop, only the label assignment: that keeps this cheap.
- From the 200 null differences, compute null_mean, null_sd, and an
  empirical two-sided p-value (fraction of |null differences| >= |observed|).

Hard requirements:
- Assign a JSON-serializable dict to a variable named `result` with EXACTLY
  these keys: observed, null_mean, null_sd, empirical_p, n_perm (n_perm
  must be the integer 200).
- Produce ONE matplotlib figure: a histogram of the null distribution with
  the observed statistic marked (e.g. a vertical line), saved with
  plt.savefig(OUT_PNG, dpi=110, bbox_inches='tight'). OUT_PNG is a string
  already in your namespace.
- Use ONLY scanpy/numpy/pandas/matplotlib. Do NOT import os, sys,
  subprocess, requests, pathlib, or open files. No network, no filesystem
  except savefig.
- Use np.random.default_rng or np.random.permutation for the label shuffles.
- If the group/condition column has more than 2 categories, pick the two
  groups the original result actually compared.
- Return ONLY a single Python code block, no prose."""


DE_NULL_CONTROL_CONTRACT = """You are a bioinformatics coding agent inside a running Python process. You
already computed a differential-expression (DE) analysis on this dataset
that returned a list of DE genes; your job now is to measure the
FALSE-POSITIVE FLOOR of that same DE method with an honest known-null, not
to confirm the original result.

An AnnData object named `adata` is ALREADY LOADED in your namespace, the
SAME dataset the original analysis used. These names are available: adata,
sc (scanpy), np, pd, plt (matplotlib.pyplot). This is a FRESH process: none
of the original analysis's variables are in memory, so recompute anything
you need from `adata`.

You are given the ORIGINAL QUESTION, the ORIGINAL ANALYSIS CODE that ran,
and the ORIGINAL RESULT (a DE gene list / DE output).

Construct the honest known-null at the GUIDE level, NOT a random split of
cells (a random split of control cells hides real technical/guide-level
variation and returns a dishonestly optimistic near-zero floor):
- Find the control condition (e.g. a `perturbation` or similar obs column
  equal to "control") and, within it, the guide-identity column (e.g.
  `guide_id`) that distinguishes individual non-targeting guides.
- If there is no control group, or fewer than 2 distinct non-targeting
  guide values within the control group, you CANNOT build a null: raise a
  ValueError with a short, honest message explaining why (e.g. "no control
  group in this dataset" or "fewer than 2 non-targeting guides"). Do NOT
  fabricate a result in that case.
- Otherwise, pick two distinct non-targeting guide values within the
  control group, subsample both groups to the SAME n per group (~600
  cells, or the minimum available count if fewer than 600), and rerun the
  IDENTICAL DE method the original analysis code used, comparing these two
  guide groups against each other.
- Count the number of DE genes returned by this guide-vs-guide comparison:
  this is the known-null / false-positive-floor gene count.

Hard requirements:
- Assign a JSON-serializable dict to a variable named `result` with EXACTLY
  these keys: known_null_gene_count (int, the guide-vs-guide null gene
  count), observed_gene_count (int, the gene count from the ORIGINAL
  RESULT, for comparison), n_per_group (int, the matched n used per guide
  group).
- Produce ONE matplotlib figure: a bar chart comparing observed_gene_count
  vs known_null_gene_count, saved with plt.savefig(OUT_PNG, dpi=110,
  bbox_inches='tight'). OUT_PNG is a string already in your namespace.
- Use ONLY scanpy/numpy/pandas/matplotlib. Do NOT import os, sys,
  subprocess, requests, pathlib, or open files. No network, no filesystem
  except savefig.
- Use np.random.default_rng for the matched subsampling (deterministic
  seed acceptable).
- Return ONLY a single Python code block, no prose."""


def _has_score_shift(result: dict) -> bool:
    """Applicability heuristic for the negative control: does `result` look
    like a group/condition comparison worth trying to falsify?

    Deliberately conservative, two conditions both required:
    1. No "error" key: an honest-failure result (e.g.
       {"error": ..., "note": ...}) is not a claim, so there is nothing to
       falsify.
    2. At least 2 numeric values in `result` (a single scalar like
       {"n_obs": 30} cannot be "a difference between groups"), AND at least
       one key name signals a score/comparison
       ("score", "diff", "delta", "shift", "effect", "fold") -- this is how
       the model's own result dicts name group comparisons in this codebase
       (see GOOD_RESPONSE_SCORE_SHIFT-style results in the tests).

    False positives just mean an unnecessary (harmless, best-effort) control
    attempt; false negatives just mean a skipped control. Neither corrupts
    the analysis result itself.
    """
    if not isinstance(result, dict) or "error" in result:
        return False

    def _is_numeric(v):
        return isinstance(v, (int, float)) and not isinstance(v, bool)

    numeric_vals = [v for v in result.values() if _is_numeric(v)]
    if len(numeric_vals) < 2:
        return False

    signal_words = ("score", "diff", "delta", "shift", "effect", "fold")
    return any(w in str(k).lower() for k in result.keys() for w in signal_words)


def _is_de_gene_list(result: dict) -> bool:
    """Applicability heuristic for the DE-gene-list negative control: does
    `result` carry a DE gene list (a list of gene names / DE output)?

    Deliberately conservative, two conditions both required:
    1. No "error" key: an honest-failure result (e.g.
       {"error": ..., "note": ...}) is not a claim, so there is nothing to
       falsify.
    2. At least one value in `result` is a non-empty list/tuple of strings
       (a gene list) under a key whose name contains "gene" (e.g.
       "de_genes", "significant_genes", "genes") -- this is how the
       model's own result dicts name a DE gene list in this codebase.

    A score-shift dict (mean/diff/shift floats only, no list value) and a
    trivial dict ({"n_obs": 30}) both fail condition 2. A pathological result
    that carries BOTH score-shift floats and a gene list could satisfy this
    detector and _has_score_shift at once, so disjointness is NOT guaranteed
    by the two predicates: the "at most one control path" invariant is
    enforced by analyze()'s if/elif ordering (score-shift is checked first
    and wins). False positives just mean an unnecessary (harmless,
    best-effort) control attempt; false negatives just mean a skipped
    control. Neither corrupts the analysis result itself.
    """
    if not isinstance(result, dict) or "error" in result:
        return False

    def _is_gene_list(v):
        return (
            isinstance(v, (list, tuple))
            and len(v) > 0
            and all(isinstance(x, str) for x in v)
        )

    return any(
        "gene" in str(k).lower() and _is_gene_list(v) for k, v in result.items()
    )


def _seed_message(schema: str, question: str) -> dict:
    """The first user turn: contract + dataset schema + question, exactly as
    the prototype's main() builds it. Shared by generate_code_stream (first
    call) and analyze (rebuilding conversation state before the first
    retry)."""
    return {
        "role": "user",
        "content": f"{CONTRACT}\n\n=== DATASET ===\n{schema}\n\n=== QUESTION ===\n{question}",
    }


def _threaded_seed_messages(schema: str, question: str, history: list) -> list:
    """Phase F refine loop: seed the code-gen conversation with prior turns
    BEFORE the new refine instruction, so generate_code_stream builds on
    what the model already wrote rather than starting fresh.

    Shape (mirrors how the conversation would actually have unfolded):
    - first user turn: CONTRACT + dataset schema + the first retained
      question (exactly like _seed_message's first-turn format, so the
      model gets the same grounding on turn 1 of the thread);
    - for each retained prior turn: an assistant turn with that turn's code
      (as a python code block), then a user turn stating that turn's
      computed result (JSON) and the next instruction, framed as a refine;
    - the final such user turn carries the NEW `question` as the refine
      instruction.

    Caps to the last MAX_HISTORY_TURNS prior turns. If older turns are
    dropped, an explicit "[earlier turns omitted for brevity]" note is
    appended to the seed so the cap is never a silent truncation.
    """
    truncated = len(history) > MAX_HISTORY_TURNS
    turns = history[-MAX_HISTORY_TURNS:] if truncated else history

    seed_content = (
        f"{CONTRACT}\n\n=== DATASET ===\n{schema}\n\n=== QUESTION ===\n{turns[0]['question']}"
    )
    if truncated:
        seed_content += "\n\n[earlier turns omitted for brevity]"
    messages = [{"role": "user", "content": seed_content}]

    for i, turn in enumerate(turns):
        messages.append({
            "role": "assistant",
            "content": f"```python\n{turn['code']}\n```",
        })
        next_question = turns[i + 1]["question"] if i + 1 < len(turns) else question
        result_json = json.dumps(turn["result"], indent=2)
        messages.append({
            "role": "user",
            "content": (
                f"=== COMPUTED RESULT ===\n{result_json}\n\n"
                f"Now refine/modify the analysis: {next_question}. Same "
                "contract: define result, save OUT_PNG, honest refusal if "
                "the data cannot answer."
            ),
        })
    return messages


def generate_code_stream(client, schema: str, question: str, prior_messages: list):
    """Streaming replacement for the old non-streaming generate_code: same
    message assembly and return contract (raw_text, code), but yields
    ("delta", text_chunk) events as tokens arrive from the Anthropic
    streaming API, then a final ("done", raw, code) event.

    If prior_messages is empty, seeds the first user turn from schema +
    question (as the prototype does). Otherwise sends prior_messages as the
    running conversation.
    """
    messages = prior_messages if prior_messages else [_seed_message(schema, question)]

    with client.messages.stream(
        model=MODEL,
        max_tokens=MAX_TOKENS,
        messages=messages,
    ) as stream:
        for text in stream.text_stream:
            yield "delta", text
        final = stream.get_final_message()

    raw = "".join(
        b.text for b in final.content if getattr(b, "type", None) == "text"
    )
    code = extract_code(raw)
    yield "done", raw, code


def interpret(client, question: str, result: dict) -> str:
    """Turn a computed `result` dict into 2-3 plain-English sentences for a
    non-expert. This is the ONLY place model prose appears in a result, so
    the prompt grounds every sentence in the actual numbers by embedding the
    real `question` and the JSON-serialized `result` and explicitly
    forbidding claims beyond what `result` shows. Non-streaming call, Sonnet
    (not Opus, which generate_code_stream uses). Returns the extracted text
    using the same join-content-blocks-where-type==text pattern as
    generate_code_stream.
    """
    result_json = json.dumps(result, indent=2)
    prompt = (
        "A user asked this question about a single-cell dataset:\n\n"
        f"{question}\n\n"
        "Here is the computed result (the ONLY facts you may use):\n\n"
        f"{result_json}\n\n"
        "Write 2 to 3 plain-English sentences for a non-expert explaining "
        "what this result shows in answer to the question. Ground every "
        "statement strictly in the numbers above. Do NOT add claims, "
        "mechanisms, or biology that are not directly supported by this "
        "result. Do not use em dashes. Be concise."
    )

    resp = client.messages.create(
        model=INTERPRET_MODEL,
        max_tokens=MAX_TOKENS,
        messages=[{"role": "user", "content": prompt}],
    )
    return "".join(
        b.text for b in resp.content if getattr(b, "type", None) == "text"
    )


def _control_seed_message(schema: str, question: str, analysis_code: str, result: dict) -> dict:
    """The control's first (and only initially-seeded) user turn: the
    control contract plus dataset schema, the original question, the
    original analysis code, and the original result, so the model can
    recompute the same score and falsify the same claim it just made."""
    result_json = json.dumps(result, indent=2)
    content = (
        f"{CONTROL_CONTRACT}\n\n=== DATASET ===\n{schema}\n\n"
        f"=== ORIGINAL QUESTION ===\n{question}\n\n"
        f"=== ORIGINAL ANALYSIS CODE ===\n{analysis_code}\n\n"
        f"=== ORIGINAL RESULT ===\n{result_json}"
    )
    return {"role": "user", "content": content}


def _run_control(client, schema: str, question: str, analysis_code: str, result: dict,
                  dataset_path: str, max_attempts: int = 3):
    """Best-effort negative control: ask Claude for a label-permutation
    control snippet and run it in the sandbox, retrying on failure with the
    same self-debug pattern analyze() uses for the main analysis. Returns
    the run_in_subprocess output dict ({"result", "figure_png_b64", ...}) on
    success, or None if every attempt fails.

    Never raises: a failing control must not fail the whole analysis, and
    this function never fabricates a result on failure -- it only returns
    what run_in_subprocess actually computed, or None. Control code_delta
    tokens are not streamed (the demo streams the analysis code, not the
    control); only the final generated code is used.
    """
    messages = [_control_seed_message(schema, question, analysis_code, result)]

    for attempt in range(1, max_attempts + 1):
        raw = code = None
        for event in generate_code_stream(client, schema, question, messages):
            if event[0] != "delta":
                _, raw, code = event

        try:
            return sandbox.run_in_subprocess(code, dataset_path)
        except (SandboxExecutionError, SandboxTimeoutError, UnsafeCodeError, SyntaxError) as exc:
            if attempt == max_attempts:
                return None
            tb = str(exc)
            messages.append({"role": "assistant", "content": raw})
            messages.append({
                "role": "user",
                "content": (
                    f"Your control code raised this error when executed:\n\n{tb}\n\n"
                    "Fix the code and return the full corrected script as one "
                    "Python code block. Same contract (define `result` with "
                    "observed/null_mean/null_sd/empirical_p/n_perm keys, "
                    "n_perm=200, and save OUT_PNG)."
                ),
            })
            continue
    return None


def _de_control_seed_message(schema: str, question: str, analysis_code: str, result: dict) -> dict:
    """The DE-null control's first seeded user turn: the DE-null control
    contract plus dataset schema, the original question, the original
    analysis code, and the original DE-gene-list result, so the model can
    build the guide-level known-null and compare it against the same gene
    count the original analysis claimed."""
    result_json = json.dumps(result, indent=2)
    content = (
        f"{DE_NULL_CONTROL_CONTRACT}\n\n=== DATASET ===\n{schema}\n\n"
        f"=== ORIGINAL QUESTION ===\n{question}\n\n"
        f"=== ORIGINAL ANALYSIS CODE ===\n{analysis_code}\n\n"
        f"=== ORIGINAL RESULT ===\n{result_json}"
    )
    return {"role": "user", "content": content}


def _run_de_null_control(client, schema: str, question: str, analysis_code: str, result: dict,
                          dataset_path: str, max_attempts: int = 3):
    """Best-effort DE-gene-list negative control: ask Claude for a
    guide-level known-null control snippet and run it in the sandbox,
    retrying on failure with the same self-debug pattern _run_control uses.
    Returns the run_in_subprocess output dict
    ({"result", "figure_png_b64", ...}) on success, or None if every
    attempt fails.

    A dataset with no control group or fewer than 2 non-targeting control
    guides cannot form a known-null: the DE_NULL_CONTROL_CONTRACT instructs
    the model to raise ValueError in that case rather than fabricate a
    floor, which surfaces here as a SandboxExecutionError like any other
    runtime failure and, after max_attempts, resolves to None (an honest
    control_failed upstream in analyze(), never a fabricated result).

    Never raises: a failing control must not fail the whole analysis.
    Control code_delta tokens are not streamed, same as _run_control.
    """
    messages = [_de_control_seed_message(schema, question, analysis_code, result)]

    for attempt in range(1, max_attempts + 1):
        raw = code = None
        for event in generate_code_stream(client, schema, question, messages):
            if event[0] != "delta":
                _, raw, code = event

        try:
            return sandbox.run_in_subprocess(code, dataset_path)
        except (SandboxExecutionError, SandboxTimeoutError, UnsafeCodeError, SyntaxError) as exc:
            if attempt == max_attempts:
                return None
            tb = str(exc)
            messages.append({"role": "assistant", "content": raw})
            messages.append({
                "role": "user",
                "content": (
                    f"Your control code raised this error when executed:\n\n{tb}\n\n"
                    "Fix the code and return the full corrected script as one "
                    "Python code block. Same contract (define `result` with "
                    "known_null_gene_count/observed_gene_count/n_per_group "
                    "keys, and save OUT_PNG). If the reason is a genuinely "
                    "missing known-null (no control group or fewer than 2 "
                    "non-targeting guides), raise ValueError with that "
                    "honest reason instead."
                ),
            })
            continue
    return None


def _control_events(control_out):
    """Shared terminal-event emission for both control paths: on success
    control_result -> control_figure; on failure (control_out is None) a
    single control_failed with a short honest reason, never a fabricated
    result. Both _run_control and _run_de_null_control return the same
    shape ({"result", "figure_png_b64", ...} or None), so one emitter
    serves both call sites in analyze()."""
    if control_out is not None:
        yield {"type": "control_result", "result": control_out["result"]}
        yield {"type": "control_figure", "png_b64": control_out["figure_png_b64"]}
    else:
        # Control failed after its retries (or, for the DE-null control,
        # honestly determined no known-null exists). Emit an explicit
        # terminal-for-control event so a UI that enters its `controlling`
        # phase on control_start always sees that phase resolve.
        yield {"type": "control_failed",
               "reason": "negative control could not be computed"}


def analyze(client, dataset_id: str, question: str, max_attempts: int = 4, history: list = None):
    """Generator: the self-debug loop. Loads the dataset, then loops
    attempts 1..max_attempts calling generate_code_stream and running the
    result in the sandbox, yielding structured events at each step:

    code_delta {"type", "text"}                   -- streamed code-gen token
    code_done  {"type", "attempt", "code"}
    run_start  {"type", "attempt"}
    run_error  {"type", "attempt", "traceback"}   -- attempt failed
    run_retry  {"type", "attempt"}                -- next attempt about to start
    result     {"type", "result"}                 -- computed result dict
    figure     {"type", "png_b64"}                -- the saved figure
    interpretation {"type", "text"}               -- plain-English summary
    control_start  {"type"}                       -- negative control attempted
    control_result {"type", "result"}             -- control's result dict
    control_figure {"type", "png_b64"}            -- control's null-distribution figure
    control_failed {"type", "reason"}             -- control could not be computed
    done       {"type", "attempts"}               -- terminal, success
    failed     {"type", "reason"}                 -- terminal, out of attempts

    Owns the running `messages` conversation exactly like the prototype's
    main() loop: on a run error it appends the assistant's raw text and a
    "fix this error" user turn, then retries.

    `history` (Phase F refine loop) is an optional list of prior turns,
    each {"question", "code", "result"}, oldest first, from earlier turns
    in the same conversation thread. When history is None/empty, `messages`
    starts as [] and generate_code_stream seeds the first turn itself
    (byte-identical to the original first-turn-only behavior). When history
    is non-empty, `messages` is pre-seeded via _threaded_seed_messages with
    the prior question(s), code, and result(s) before the new instruction,
    so this attempt's code-gen call builds on the prior turns instead of
    starting fresh. Everything downstream (the self-debug retry loop,
    result/figure/interpretation, the negative controls) is unchanged and
    runs per turn exactly as it does for a first-turn analysis.

    After a successful run, analyze routes the result to AT MOST ONE
    best-effort automatic negative control, by result shape:
    - if _has_score_shift(result): the Task 7 label-permutation control
      (see _run_control), falsifying a claimed group/condition score shift
      and reporting its honest empirical p-value.
    - elif _is_de_gene_list(result): the DE-gene-list known-null control
      (see _run_de_null_control), measuring the false-positive floor of the
      same DE method via a guide-level known-null (two non-targeting
      guides within the control condition), and reporting that floor gene
      count against the analysis's observed gene count.
    - else: no control, straight to done.
    Both control paths share one event contract and one terminal emitter
    (_control_events): on success control_start -> control_result ->
    control_figure -> done; on failure (including the DE-null control's
    honest "no known-null exists" case) control_start -> control_failed ->
    done. When neither applies, NO control_* event is emitted at all. A
    skipped or failed control never fails the analysis and never fabricates
    a p-value or a gene count.
    """
    adata = datasets.load(dataset_id)
    schema = datasets.schema_card(adata)
    dataset_path = datasets.DATASETS[dataset_id]["path"]

    messages: list = _threaded_seed_messages(schema, question, history) if history else []

    for attempt in range(1, max_attempts + 1):
        raw = code = None
        for event in generate_code_stream(client, schema, question, messages):
            if event[0] == "delta":
                yield {"type": "code_delta", "text": event[1]}
            else:
                _, raw, code = event
        yield {"type": "code_done", "attempt": attempt, "code": code}
        yield {"type": "run_start", "attempt": attempt}

        try:
            out = sandbox.run_in_subprocess(code, dataset_path)
        except (SandboxExecutionError, SandboxTimeoutError, UnsafeCodeError, SyntaxError) as exc:
            tb = str(exc)
            yield {"type": "run_error", "attempt": attempt, "traceback": tb}

            if attempt == max_attempts:
                yield {"type": "failed", "reason": tb}
                return

            if not messages:
                messages = [_seed_message(schema, question)]
            messages.append({"role": "assistant", "content": raw})
            messages.append({
                "role": "user",
                "content": (
                    f"Your code raised this error when executed:\n\n{tb}\n\n"
                    "Fix the code and return the full corrected script as one "
                    "Python code block. Same contract (define `result`, save OUT_PNG)."
                ),
            })
            yield {"type": "run_retry", "attempt": attempt + 1}
            continue

        yield {"type": "result", "result": out["result"]}
        yield {"type": "figure", "png_b64": out["figure_png_b64"]}

        interpretation = interpret(client, question, out["result"])
        yield {"type": "interpretation", "text": interpretation}

        # A result matches AT MOST ONE control path: score-shift is checked
        # first (unchanged Task 7 behavior), DE-gene-list second, so any
        # hypothetical overlap always resolves to score-shift.
        if _has_score_shift(out["result"]):
            yield {"type": "control_start"}
            control_out = _run_control(client, schema, question, code, out["result"], dataset_path)
            yield from _control_events(control_out)
        elif _is_de_gene_list(out["result"]):
            yield {"type": "control_start"}
            control_out = _run_de_null_control(client, schema, question, code, out["result"], dataset_path)
            yield from _control_events(control_out)

        yield {"type": "done", "attempts": attempt}
        return
