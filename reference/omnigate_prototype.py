"""
OmniGate prototype — the risky core, proven end to end.

Natural language question -> Claude writes Scanpy code -> we EXECUTE it on a
real single-cell dataset -> real computed result + real plot. On error, the
traceback is fed back to Claude and it fixes its own code (agentic debug loop).

This is a spike to prove the compute-not-generate thesis: the answer is
computed from the data by code that ran, not generated as text by the model.

Run:
  cd pipeline && .venv/bin/python omnigate_prototype.py "your question"

NOTE: this exec()s model-written code with a light denylist only. It is a
LOCAL prototype, not a sandbox. Do not point it at untrusted input or run it
anywhere exposed.
"""

import io
import json
import os
import re
import sys
import traceback
import contextlib

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np
import pandas as pd
import scanpy as sc

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
REPO_ROOT = os.path.dirname(SCRIPT_DIR)
DATA = os.path.join(REPO_ROOT, "data", "raw", "papalexi_subset.h5ad")
OUT_PNG = os.path.join(SCRIPT_DIR, "omnigate_out.png")
MODEL = "claude-sonnet-5"
MAX_ATTEMPTS = 4

# Light denylist. NOT a security boundary — a prototype guardrail only.
FORBIDDEN = [
    r"\bimport\s+os\b", r"\bimport\s+sys\b", r"\bimport\s+subprocess\b",
    r"\bimport\s+socket\b", r"\bimport\s+shutil\b", r"\b__import__\b",
    r"\beval\s*\(", r"\bexec\s*\(", r"\bopen\s*\(", r"\brequests\b",
    r"\burllib\b", r"\bPath\s*\(", r"\bpathlib\b", r"\bos\.", r"\bsys\.",
]


def load_key() -> str:
    """Read ANTHROPIC_API_KEY from .env without ever printing it."""
    env_path = os.path.join(REPO_ROOT, ".env")
    if os.environ.get("ANTHROPIC_API_KEY"):
        return os.environ["ANTHROPIC_API_KEY"]
    with open(env_path) as f:
        for line in f:
            if line.startswith("ANTHROPIC_API_KEY="):
                return line.split("=", 1)[1].strip()
    raise SystemExit("No ANTHROPIC_API_KEY in environment or .env")


def schema_card(adata) -> str:
    """Compact, honest description of the dataset for the model."""
    obs = adata.obs
    lines = [
        f"AnnData shape: {adata.n_obs} cells x {adata.n_vars} genes",
        f"X: {type(adata.X).__name__}, dtype {adata.X.dtype} "
        f"(values look {'log-like' if float(adata.X.max()) < 30 else 'count-like'}, "
        f"max {float(adata.X.max()):.1f})",
        "obs columns (name: dtype, example values):",
    ]
    for c in obs.columns:
        col = obs[c]
        if col.dtype == object or str(col.dtype).startswith("category"):
            vals = list(pd.Series(col.astype(str)).value_counts().head(4).index)
            lines.append(f"  - {c}: categorical, e.g. {vals}")
        else:
            lines.append(f"  - {c}: {col.dtype}, range "
                         f"[{float(col.min()):.2f}, {float(col.max()):.2f}]")
    lines.append(f"var_names are HGNC gene symbols, e.g. "
                 f"{list(adata.var_names[:6])} ... (interferon genes like "
                 f"MX1, ISG15, IFI6, STAT1, IRF1, CXCL10 may be present)")
    return "\n".join(lines)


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


def check_forbidden(code: str):
    for pat in FORBIDDEN:
        if re.search(pat, code):
            raise ValueError(f"code rejected by denylist: matched /{pat}/")


def sanitize(o):
    if isinstance(o, dict):
        return {str(k): sanitize(v) for k, v in o.items()}
    if isinstance(o, (list, tuple)):
        return [sanitize(v) for v in o]
    if isinstance(o, (np.integer,)):
        return int(o)
    if isinstance(o, (np.floating,)):
        return float(o)
    if isinstance(o, np.ndarray):
        return sanitize(o.tolist())
    return o


def run_code(code: str, adata):
    """Exec model code; return (result, stdout). Raises on failure."""
    check_forbidden(code)
    ns = {"adata": adata, "sc": sc, "np": np, "pd": pd, "plt": plt,
          "OUT_PNG": OUT_PNG}
    buf = io.StringIO()
    if os.path.exists(OUT_PNG):
        os.remove(OUT_PNG)
    plt.close("all")
    with contextlib.redirect_stdout(buf):
        exec(compile(code, "<claude_code>", "exec"), ns)
    if "result" not in ns:
        raise ValueError("code ran but did not define `result`")
    if not os.path.exists(OUT_PNG):
        raise ValueError("code ran but did not save a figure to OUT_PNG")
    return sanitize(ns["result"]), buf.getvalue()


def main():
    question = (sys.argv[1] if len(sys.argv) > 1 else
                "Across the perturbations, which knockout most strongly reduces "
                "the type-I interferon-stimulated gene (ISG) program versus control? "
                "Score each perturbation and show it.")
    print(f"QUESTION: {question}\n")

    adata = sc.read_h5ad(DATA)
    card = schema_card(adata)
    print("=== dataset schema given to Claude ===")
    print(card, "\n")

    import anthropic
    client = anthropic.Anthropic(api_key=load_key())

    messages = [{
        "role": "user",
        "content": f"{CONTRACT}\n\n=== DATASET ===\n{card}\n\n=== QUESTION ===\n{question}",
    }]

    for attempt in range(1, MAX_ATTEMPTS + 1):
        print(f"--- attempt {attempt}: asking Claude to write code ---")
        # Fault-injection for the debug-loop test: when OMNIGATE_TIGHT=1, the
        # first attempt gets a tight token budget so its code truncates and
        # raises a real SyntaxError at execution; later attempts get full room.
        cap = 6000
        if os.environ.get("OMNIGATE_TIGHT") == "1" and attempt == 1:
            cap = 1400
        resp = client.messages.create(
            model=MODEL, max_tokens=cap, messages=messages,
        )
        raw = "".join(b.text for b in resp.content
                      if getattr(b, "type", None) == "text")
        code = extract_code(raw)
        print(code)
        print("--- executing ---")
        try:
            result, stdout = run_code(code, adata)
        except Exception:
            tb = traceback.format_exc()
            print(f"[FAILED]\n{tb}")
            if attempt == MAX_ATTEMPTS:
                print("Out of attempts.")
                return 1
            messages.append({"role": "assistant", "content": raw})
            messages.append({"role": "user", "content":
                f"Your code raised this error when executed:\n\n{tb}\n\n"
                "Fix the code and return the full corrected script as one "
                "Python code block. Same contract (define `result`, save OUT_PNG)."})
            continue

        print("\n=== SUCCESS ===")
        if stdout.strip():
            print("stdout:", stdout.strip())
        print("result (computed from the real data):")
        print(json.dumps(result, indent=2))
        print(f"\nfigure saved: {OUT_PNG}")
        print(f"solved on attempt {attempt}/{MAX_ATTEMPTS}")
        return 0


if __name__ == "__main__":
    sys.exit(main())
