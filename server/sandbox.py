"""
OmniGate sandbox: validate model-written Python code, then run it in an
isolated subprocess.

Layer 1 (validate_code): static AST allowlist that statically rejects
unsafe import statements and bare denied names (os, eval, __import__, ...)
before code ever runs. This layer does NOT by itself defeat builtins
reflection: CPython execs a namespace with no explicit `__builtins__` key
by injecting the full real builtins module, so code that reaches those
builtins by another path (e.g. `globals()['__builtins__']`) can still call
the real `__import__`/`open`/`eval` even though the AST never contains the
literal names `os` or `__import__` as bare identifiers. DENIED_NAMES also
blocks `getattr`/`globals`/`vars`, which closes the specific reflection
path above, but that is defense in depth, not a proof that every possible
reflection route is closed at the syntax level.

Layer 2 (run_in_subprocess): the validated code is executed in a separate
child process (a fresh interpreter, not a fork of this one) with a
non-interactive matplotlib backend, best-effort POSIX resource limits, a
wall-clock timeout enforced by the parent, AND (the actual backstop for
reflection-based escapes) an explicit, reduced `__builtins__` for the
model-code exec namespace: `__import__` is replaced with a guarded wrapper
that enforces the same ALLOWED_IMPORT_ROOTS allowlist as validate_code, and
open/eval/exec/compile/input are removed outright. Because the exec
namespace is given its own `__builtins__` key, CPython does not fall back
to injecting the real builtins module, so even code that reaches
`globals()['__builtins__']` only gets the guarded/reduced set.

This is demo-grade isolation, NOT production. AST allowlist + guarded
import + reduced builtins + subprocess + rlimits + wall-clock timeout + Agg
backend raises the bar against buggy or mildly adversarial model code, but
a child process still shares the host kernel and filesystem, and a native-
extension bug (e.g. in numpy/scanpy's C code) is out of scope for either
layer. True isolation for untrusted code is a container (gVisor,
Firecracker, etc), which is the production path, not this.
"""

import ast
import base64
import json
import os
import resource
import shutil
import subprocess
import sys
import tempfile

ALLOWED_IMPORT_ROOTS = {
    "scanpy",
    "anndata",
    "numpy",
    "pandas",
    "scipy",
    "sklearn",
    "matplotlib",
    "math",
    "statistics",
    "json",
    "re",
    "collections",
    "itertools",
    "functools",
    "warnings",
    "leidenalg",
    "igraph",
}

DENIED_NAMES = {
    "os",
    "sys",
    "subprocess",
    "socket",
    "shutil",
    "pathlib",
    "requests",
    "urllib",
    "open",
    "eval",
    "exec",
    "compile",
    "__import__",
    "getattr",
    "globals",
    "vars",
}


class UnsafeCodeError(Exception):
    pass


def _is_dunder(name: str) -> bool:
    return name.startswith("__") and name.endswith("__")


def validate_code(code: str) -> None:
    tree = ast.parse(code)

    for node in ast.walk(tree):
        if isinstance(node, ast.Import):
            for alias in node.names:
                root = alias.name.split(".")[0]
                if root not in ALLOWED_IMPORT_ROOTS:
                    raise UnsafeCodeError(f"import of '{alias.name}' is not allowed")
        elif isinstance(node, ast.ImportFrom):
            root = (node.module or "").split(".")[0]
            if root not in ALLOWED_IMPORT_ROOTS:
                raise UnsafeCodeError(f"import from '{node.module}' is not allowed")
        elif isinstance(node, ast.Name):
            if node.id in DENIED_NAMES:
                raise UnsafeCodeError(f"reference to '{node.id}' is not allowed")
        elif isinstance(node, ast.Attribute):
            # Only dunder attributes are unsafe here. Denied builtins
            # (open/eval/exec/compile/__import__) are only reachable as bare
            # calls, caught by the ast.Name check above; denied module names
            # cannot be obtained without an import, blocked by the allowlist.
            # Matching Attribute.attr against DENIED_NAMES only adds false
            # positives (e.g. re.compile, DataFrame.eval).
            if _is_dunder(node.attr):
                raise UnsafeCodeError(f"attribute access '{node.attr}' is not allowed")


# --- run_in_subprocess: isolated executor ----------------------------------

CPU_LIMIT_SECONDS = 30
MEM_LIMIT_BYTES = 4 * 1024 * 1024 * 1024  # ~4GB
TERMINATE_GRACE_SECONDS = 3

# Environment variable names whose values must never reach the sandbox child.
# The model code cannot import os to read os.environ (the guarded import and
# DENIED_NAMES block that), but scrubbing the child env is a second, independent
# layer: even if a reflection route were found, the API key and any other secret
# simply are not present in the child process to read. Matches ANTHROPIC_API_KEY
# by name plus anything that looks like a secret.
_SECRET_ENV_SUBSTRINGS = ("key", "token", "secret", "password", "passwd", "credential")


def _is_secret_env_name(name: str) -> bool:
    lowered = name.lower()
    return name == "ANTHROPIC_API_KEY" or any(s in lowered for s in _SECRET_ENV_SUBSTRINGS)


def _sandbox_child_env() -> dict:
    """Copy of the parent environment with secret-looking variables removed,
    so the sandbox child (which runs model-written code) never inherits the
    API key or any other credential. PATH and the rest are preserved so the
    interpreter and its libraries still work."""
    return {k: v for k, v in os.environ.items() if not _is_secret_env_name(k)}


class SandboxTimeoutError(Exception):
    """Child process did not finish within the wall-clock timeout."""


class SandboxExecutionError(Exception):
    """Child process exited with an error; message carries its traceback
    text so it can be fed back into the self-debug loop."""


def _set_child_limits() -> None:
    """preexec_fn: applied in the child right after fork(), before exec().
    POSIX only. Each limit is wrapped independently because a platform (e.g.
    macOS, this dev machine) can reject a given limit with ValueError/OSError
    without that being fatal: the wall-clock timeout in the parent is the
    primary enforcement, these rlimits are a secondary guard."""
    try:
        resource.setrlimit(resource.RLIMIT_CPU, (CPU_LIMIT_SECONDS, CPU_LIMIT_SECONDS))
    except (ValueError, OSError):
        pass
    try:
        resource.setrlimit(resource.RLIMIT_AS, (MEM_LIMIT_BYTES, MEM_LIMIT_BYTES))
    except (ValueError, OSError):
        pass


# Runner harness written into the per-request temp dir and launched with
# sys.executable so it shares this server's venv/packages. Talks back to the
# parent via a JSON results file (not stdout: scanpy/matplotlib can print
# warnings to stdout, which would corrupt a stdout-JSON channel).
_HARNESS_SOURCE = '''"""
Isolated child-process runner for one model-written Scanpy snippet. Written
and launched by sandbox.run_in_subprocess(); not meant to be run directly.

The model code below is exec'd with an explicit, reduced __builtins__
(see _model_code_builtins): __import__ is replaced with a guarded wrapper
that enforces ALLOWED_IMPORT_ROOTS (the same allowlist sandbox.validate_code
checks statically), and open/eval/exec/compile/input are removed. This is
the runtime backstop against builtins reflection (e.g.
globals()["__builtins__"]): because the exec namespace already carries a
__builtins__ key, CPython does not inject the real, unrestricted builtins
module in its place.
"""
import builtins as _builtins_module
import contextlib
import io
import json
import os
import sys
import traceback

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np
import pandas as pd
import scanpy as sc

# Filled in by sandbox.run_in_subprocess() via a literal string substitution
# of the exact ALLOWED_IMPORT_ROOTS set defined in sandbox.py, so this
# harness and validate_code always share one allowlist.
ALLOWED_IMPORT_ROOTS = __ALLOWED_IMPORT_ROOTS_PLACEHOLDER__

_real_import = _builtins_module.__import__

_FORBIDDEN_BUILTINS = ("open", "eval", "exec", "compile", "input", "execfile", "reload")


def _guarded_import(name, *args, **kwargs):
    root = name.split(".")[0]
    if root not in ALLOWED_IMPORT_ROOTS:
        raise ImportError("import of '%s' is not allowed in the sandbox" % name)
    return _real_import(name, *args, **kwargs)


def _model_code_builtins():
    """A copy (never the live builtins module __dict__) of the child's
    builtins, with __import__ swapped for the guarded wrapper above and the
    dangerous file/eval-family builtins removed outright. Model analysis
    code never needs open/eval/exec/compile/input; legitimate `import numpy
    as np` / `from sklearn.decomposition import PCA` style imports still
    work through _guarded_import."""
    base = dict(vars(_builtins_module))
    base["__import__"] = _guarded_import
    for name in _FORBIDDEN_BUILTINS:
        base.pop(name, None)
    return base


def sanitize(o):
    if isinstance(o, dict):
        return {str(k): sanitize(v) for k, v in o.items()}
    if isinstance(o, (list, tuple)):
        return [sanitize(v) for v in o]
    # Extends the prototype's sanitize to cover numpy bool, which the
    # prototype missed. np.bool_ is NOT an np.integer, so it needs its own
    # branch and it must come before the np.integer check.
    if isinstance(o, (np.bool_,)):
        return bool(o)
    if isinstance(o, (np.integer,)):
        return int(o)
    if isinstance(o, (np.floating,)):
        return float(o)
    if isinstance(o, np.ndarray):
        return sanitize(o.tolist())
    return o


def main():
    dataset_path, out_png, code_path, results_path = sys.argv[1:5]

    with open(code_path) as f:
        code = f.read()

    buf = io.StringIO()
    try:
        adata = sc.read_h5ad(dataset_path)
        # Explicit __builtins__ key: CPython only injects the real,
        # unrestricted builtins module when the exec globals dict has no
        # __builtins__ key at all. Providing our own guarded/reduced one
        # here is what stops globals()["__builtins__"] reflection from
        # reaching the real __import__/open/eval/exec/compile.
        ns = {"adata": adata, "sc": sc, "np": np, "pd": pd, "plt": plt,
              "OUT_PNG": out_png, "__builtins__": _model_code_builtins()}
        with contextlib.redirect_stdout(buf):
            exec(compile(code, "<model_code>", "exec"), ns)
        if "result" not in ns:
            raise ValueError("code ran but did not define `result`")
        if not os.path.exists(out_png):
            raise ValueError("code ran but did not save a figure to OUT_PNG")
        payload = {"ok": True, "result": sanitize(ns["result"]),
                   "stdout": buf.getvalue()}
        # Serialize INSIDE the try. A residual non-serializable value (one
        # sanitize did not cover) must raise here and fall into the except
        # path so the parent gets a valid ok=False error payload, never a
        # truncated file it mistakes for success.
        text = json.dumps(payload)
    except Exception:
        payload = {"ok": False, "traceback": traceback.format_exc(),
                   "stdout": buf.getvalue()}
        text = json.dumps(payload)

    with open(results_path, "w") as f:
        f.write(text)


if __name__ == "__main__":
    main()
'''


def run_in_subprocess(code: str, dataset_path: str, timeout: int = 45) -> dict:
    """
    Validate then run model-written Scanpy code in an isolated child
    process. Returns {"result": dict, "figure_png_b64": str, "stdout": str}.

    Raises UnsafeCodeError if validate_code rejects the code (no subprocess
    is spawned in that case), SandboxTimeoutError if the child overruns the
    wall-clock timeout, or SandboxExecutionError (carrying the child's
    traceback text) if the child raised or did not honor the result/figure
    contract.
    """
    validate_code(code)  # raises UnsafeCodeError; must run before any spawn

    tmp_dir = tempfile.mkdtemp(prefix="omnigate_sandbox_")
    try:
        out_png = os.path.join(tmp_dir, "out.png")
        code_path = os.path.join(tmp_dir, "model_code.py")
        results_path = os.path.join(tmp_dir, "results.json")
        harness_path = os.path.join(tmp_dir, "harness.py")

        with open(code_path, "w") as f:
            f.write(code)
        # Single source of truth: substitute the literal ALLOWED_IMPORT_ROOTS
        # set defined above into the harness source, so the child's guarded
        # import always enforces exactly the allowlist validate_code checks.
        harness_source = _HARNESS_SOURCE.replace(
            "__ALLOWED_IMPORT_ROOTS_PLACEHOLDER__", repr(ALLOWED_IMPORT_ROOTS)
        )
        with open(harness_path, "w") as f:
            f.write(harness_source)

        preexec = _set_child_limits if os.name == "posix" else None

        proc = subprocess.Popen(
            [sys.executable, harness_path, dataset_path, out_png, code_path, results_path],
            cwd=tmp_dir,
            preexec_fn=preexec,
            env=_sandbox_child_env(),  # never hand the child the API key or any secret
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
        )
        try:
            _, stderr = proc.communicate(timeout=timeout)
        except subprocess.TimeoutExpired:
            proc.terminate()
            try:
                proc.communicate(timeout=TERMINATE_GRACE_SECONDS)
            except subprocess.TimeoutExpired:
                proc.kill()
                proc.communicate()
            raise SandboxTimeoutError(
                f"code did not finish within {timeout}s wall-clock timeout"
            )

        if not os.path.exists(results_path):
            raise SandboxExecutionError(
                "child process produced no results (exit code "
                f"{proc.returncode}): {stderr.decode(errors='replace')}"
            )

        with open(results_path) as f:
            payload = json.load(f)

        if not payload.get("ok"):
            raise SandboxExecutionError(payload.get("traceback", "unknown sandbox error"))

        with open(out_png, "rb") as f:
            png_bytes = f.read()

        return {
            "result": payload["result"],
            "figure_png_b64": base64.b64encode(png_bytes).decode("ascii"),
            "stdout": payload["stdout"],
        }
    finally:
        shutil.rmtree(tmp_dir, ignore_errors=True)
