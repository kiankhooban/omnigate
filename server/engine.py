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
- Be robust: if a gene is missing, filter to genes present in adata.var_names.
- Return ONLY a single Python code block, no prose."""


def extract_code(text: str) -> str:
    m = re.search(r"```(?:python)?\s*(.*?)```", text, re.DOTALL)
    return (m.group(1) if m else text).strip()


def _seed_message(schema: str, question: str) -> dict:
    """The first user turn: contract + dataset schema + question, exactly as
    the prototype's main() builds it. Shared by generate_code_stream (first
    call) and analyze (rebuilding conversation state before the first
    retry)."""
    return {
        "role": "user",
        "content": f"{CONTRACT}\n\n=== DATASET ===\n{schema}\n\n=== QUESTION ===\n{question}",
    }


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


def analyze(client, dataset_id: str, question: str, max_attempts: int = 4):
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
    done       {"type", "attempts"}               -- terminal, success
    failed     {"type", "reason"}                 -- terminal, out of attempts

    Owns the running `messages` conversation exactly like the prototype's
    main() loop: on a run error it appends the assistant's raw text and a
    "fix this error" user turn, then retries.
    """
    adata = datasets.load(dataset_id)
    schema = datasets.schema_card(adata)
    dataset_path = datasets.DATASETS[dataset_id]["path"]

    messages: list = []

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

        yield {"type": "done", "attempts": attempt}
        return
