"""
Tests for sandbox.py: validate_code() (pure static AST analysis) and
run_in_subprocess() (isolated executor). No API key required. The
executor tests spawn real child processes but point them at a tiny
synthetic AnnData fixture, not a real dataset, so they run in seconds.
"""

import base64
import sys
import time
from pathlib import Path

import anndata
import numpy as np
import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import sandbox
from sandbox import (
    SandboxExecutionError,
    SandboxTimeoutError,
    UnsafeCodeError,
    run_in_subprocess,
    validate_code,
)


ALLOWED_IMPORT_SNIPPETS = [
    "import scanpy",
    "import scanpy as sc",
    "import numpy",
    "import numpy as np",
    "import pandas",
    "import pandas as pd",
    "import matplotlib.pyplot",
    "import matplotlib.pyplot as plt",
    "from matplotlib import pyplot",
    "import sklearn",
    "import sklearn.decomposition",
    "from sklearn.decomposition import PCA",
    "import scipy",
    "from scipy import stats",
    "import leidenalg",
    "import igraph",
    "import json",
    "import re",
    "import math",
    "import collections",
    "import itertools",
    "import functools",
    "import statistics",
    "import warnings",
    "import anndata",
]


@pytest.mark.parametrize("snippet", ALLOWED_IMPORT_SNIPPETS)
def test_allowed_imports_pass(snippet):
    validate_code(snippet)


DENIED_IMPORT_SNIPPETS = [
    "import os",
    "import sys",
    "import subprocess",
    "import socket",
    "import shutil",
    "import pathlib",
    "import requests",
    "import urllib",
    "from os import path",
    "from subprocess import Popen",
]


@pytest.mark.parametrize("snippet", DENIED_IMPORT_SNIPPETS)
def test_denied_imports_raise(snippet):
    with pytest.raises(UnsafeCodeError):
        validate_code(snippet)


DENIED_CONSTRUCT_SNIPPETS = [
    "open('/etc/passwd')",
    "eval('1 + 1')",
    "exec('print(1)')",
    "__import__('os')",
    "x.__globals__",
    "x.__builtins__",
    "().__class__.__subclasses__()",
    "globals()",
    "getattr(x, 'y')",
    "vars()",
]


@pytest.mark.parametrize("snippet", DENIED_CONSTRUCT_SNIPPETS)
def test_denied_constructs_raise(snippet):
    with pytest.raises(UnsafeCodeError):
        validate_code(snippet)


ALLOWED_ATTR_CALL_SNIPPETS = [
    'import re\np = re.compile(r"^MT-")',
    'import pandas as pd\ndf = pd.DataFrame({"a": [1]})\ndf.eval("a + 1")',
]


@pytest.mark.parametrize("snippet", ALLOWED_ATTR_CALL_SNIPPETS)
def test_allowed_attribute_calls_pass(snippet):
    validate_code(snippet)


def test_realistic_scanpy_snippet_passes():
    code = """
import scanpy as sc
import numpy as np
import matplotlib.pyplot as plt

adata = sc.read_h5ad('data.h5ad')
sc.pp.normalize_total(adata, target_sum=1e4)
sc.pp.log1p(adata)
sc.pp.pca(adata)
sc.pp.neighbors(adata)
sc.tl.leiden(adata)
mean_expr = np.mean(adata.X)
plt.savefig('out.png')
"""
    validate_code(code)


# --- run_in_subprocess ------------------------------------------------------


@pytest.fixture(scope="module")
def tiny_h5ad(tmp_path_factory):
    """Small synthetic AnnData (20 cells x 10 genes), not a real dataset,
    so tests run in seconds rather than loading a 50-85MB file."""
    path = tmp_path_factory.mktemp("data") / "tiny.h5ad"
    ad = anndata.AnnData(np.random.rand(20, 10).astype(np.float32))
    ad.write_h5ad(path)
    return str(path)


GOOD_CODE = """
result = {"n": int(adata.n_obs)}
plt.plot([0, 1])
plt.savefig(OUT_PNG)
"""


def test_run_in_subprocess_good_snippet_returns_result_and_png(tiny_h5ad):
    out = run_in_subprocess(GOOD_CODE, tiny_h5ad, timeout=30)

    assert out["result"]["n"] == 20
    assert out["figure_png_b64"]
    png_bytes = base64.b64decode(out["figure_png_b64"])
    assert png_bytes[:8] == b"\x89PNG\r\n\x1a\n"


TIMEOUT_CODE = "while True:\n    pass\n"


def test_run_in_subprocess_kills_infinite_loop_on_timeout(tiny_h5ad):
    start = time.monotonic()
    with pytest.raises(SandboxTimeoutError):
        run_in_subprocess(TIMEOUT_CODE, tiny_h5ad, timeout=5)
    elapsed = time.monotonic() - start

    # Bounded: the 5s wall-clock timeout plus a small terminate/kill grace
    # period, not the years it would take "while True: pass" to finish on
    # its own.
    assert elapsed < 15


def test_run_in_subprocess_rejects_unsafe_code_before_spawning(tiny_h5ad, monkeypatch):
    def _fail_if_called(*args, **kwargs):
        raise AssertionError("subprocess.Popen should not be called for unsafe code")

    monkeypatch.setattr(sandbox.subprocess, "Popen", _fail_if_called)

    with pytest.raises(UnsafeCodeError):
        run_in_subprocess("import os\nresult = {}", tiny_h5ad, timeout=5)


BAD_RUNTIME_CODE = """
result = this_name_does_not_exist
plt.savefig(OUT_PNG)
"""


def test_run_in_subprocess_surfaces_child_traceback(tiny_h5ad):
    with pytest.raises(SandboxExecutionError) as exc_info:
        run_in_subprocess(BAD_RUNTIME_CODE, tiny_h5ad, timeout=30)

    message = str(exc_info.value)
    assert "NameError" in message
    assert "this_name_does_not_exist" in message


NUMPY_BOOL_CODE = """
result = {"flag": np.bool_(True)}
plt.plot([0, 1])
plt.savefig(OUT_PNG)
"""


def test_run_in_subprocess_serializes_numpy_bool(tiny_h5ad):
    # np.bool_ is not JSON-serializable and not an np.integer; sanitize must
    # convert it to a real Python bool so the result round-trips.
    out = run_in_subprocess(NUMPY_BOOL_CODE, tiny_h5ad, timeout=30)
    assert out["result"]["flag"] is True


UNSERIALIZABLE_CODE = """
result = {"s": set([1, 2, 3])}
plt.plot([0, 1])
plt.savefig(OUT_PNG)
"""


def test_run_in_subprocess_unserializable_result_raises_execution_error(tiny_h5ad):
    # A residual non-serializable value must surface as SandboxExecutionError
    # carrying a traceback, NOT as a raw json.JSONDecodeError from a truncated
    # results file.
    with pytest.raises(SandboxExecutionError) as exc_info:
        run_in_subprocess(UNSERIALIZABLE_CODE, tiny_h5ad, timeout=30)
    assert str(exc_info.value).strip()


# --- builtins-reflection escape (final-review Finding 1) --------------------
#
# The child harness execs model code in a namespace. If that namespace had no
# __builtins__ key, CPython would inject the full real builtins module, so
# code that reaches it via reflection (globals()/locals()) could still call
# the real __import__/open/eval regardless of what the AST layer rejects as
# bare syntax. These tests prove that escape is closed end to end: either
# validate_code rejects the reflection syntax outright (globals/getattr/vars
# are now denied names), or, for a variant that avoids those denied names,
# the child's guarded __import__ still refuses to import 'os'.

ESCAPE_VIA_GLOBALS_CODE = """
b = globals()['__builtins__']
imp = b['__import__'] if isinstance(b, dict) else getattr(b, '__import__')
osmod = imp('os')
result = {"leaked_cwd": osmod.getcwd()}
plt.plot([0, 1])
plt.savefig(OUT_PNG)
"""


def test_escape_via_globals_builtins_reflection_is_blocked(tiny_h5ad, monkeypatch):
    # globals()/getattr are denied names, so this must never even spawn a
    # child process: validate_code (called first inside run_in_subprocess)
    # rejects it.
    def _fail_if_called(*args, **kwargs):
        raise AssertionError("subprocess.Popen should not be called for this escape snippet")

    monkeypatch.setattr(sandbox.subprocess, "Popen", _fail_if_called)

    with pytest.raises(UnsafeCodeError):
        run_in_subprocess(ESCAPE_VIA_GLOBALS_CODE, tiny_h5ad, timeout=10)


# locals()/vars-free... uses `locals()`, which is deliberately NOT a denied
# name (only getattr/globals/vars were added), so this snippet passes the
# static AST layer. It must still fail at runtime: the child's exec
# namespace carries its own reduced __builtins__ (see
# sandbox._HARNESS_SOURCE / _model_code_builtins), so
# ns['__builtins__']['__import__'] is the guarded wrapper, not the real
# __import__, and it refuses to import 'os'.
DIRECT_REFLECTION_ESCAPE_CODE = """
ns_builtins = locals()['__builtins__']
imp = ns_builtins['__import__']
osmod = imp('os')
result = {"leaked_cwd": osmod.getcwd()}
plt.plot([0, 1])
plt.savefig(OUT_PNG)
"""


def test_direct_reflection_variant_still_cannot_import_os(tiny_h5ad):
    # Sanity: this variant must actually clear the AST layer (proving the
    # test exercises the runtime guard, not just validate_code again).
    validate_code(DIRECT_REFLECTION_ESCAPE_CODE)

    with pytest.raises(SandboxExecutionError) as exc_info:
        run_in_subprocess(DIRECT_REFLECTION_ESCAPE_CODE, tiny_h5ad, timeout=10)

    message = str(exc_info.value)
    assert "ImportError" in message
    assert "not allowed in the sandbox" in message


LEGITIMATE_ALLOWLISTED_IMPORTS_CODE = """
import numpy as np
import scanpy as sc
import matplotlib.pyplot as plt
from sklearn.decomposition import PCA

pca = PCA(n_components=2)
coords = pca.fit_transform(np.random.rand(adata.n_obs, 3))
result = {"n_obs": int(adata.n_obs), "pca_shape": list(coords.shape)}
plt.plot([0, 1])
plt.savefig(OUT_PNG)
"""


def test_legitimate_allowlisted_imports_still_run_through_guarded_import(tiny_h5ad):
    # Proves the guarded __import__ did not break the imports model code
    # actually needs: numpy, scanpy, matplotlib.pyplot, and a from-import of
    # an allowlisted submodule (sklearn.decomposition.PCA), each re-imported
    # inside the model code (not just relying on the names the harness
    # already injected into the namespace).
    out = run_in_subprocess(LEGITIMATE_ALLOWLISTED_IMPORTS_CODE, tiny_h5ad, timeout=30)

    assert out["result"]["n_obs"] == 20
    assert out["result"]["pca_shape"] == [20, 2]
    assert out["figure_png_b64"]


# --- child environment scrub (API key never reaches the sandbox child) -------


def test_sandbox_child_env_strips_secrets_keeps_path(monkeypatch):
    monkeypatch.setenv("ANTHROPIC_API_KEY", "sk-ant-should-not-leak")
    monkeypatch.setenv("AWS_SECRET_ACCESS_KEY", "shh")
    monkeypatch.setenv("SOME_API_TOKEN", "shh")
    monkeypatch.setenv("DB_PASSWORD", "shh")
    monkeypatch.setenv("PATH", "/usr/bin:/bin")
    monkeypatch.setenv("HOME", "/home/kian")

    env = sandbox._sandbox_child_env()

    assert "ANTHROPIC_API_KEY" not in env
    assert "AWS_SECRET_ACCESS_KEY" not in env
    assert "SOME_API_TOKEN" not in env
    assert "DB_PASSWORD" not in env
    # Non-secret vars the interpreter needs are preserved.
    assert env["PATH"] == "/usr/bin:/bin"
    assert env["HOME"] == "/home/kian"


def test_run_in_subprocess_still_works_with_api_key_in_parent_env(tiny_h5ad, monkeypatch):
    # Even if the API key is exported into the parent environment, the child
    # runs fine (env scrub does not break execution) and never inherits it.
    monkeypatch.setenv("ANTHROPIC_API_KEY", "sk-ant-should-not-leak")

    out = run_in_subprocess(GOOD_CODE, tiny_h5ad, timeout=30)

    assert out["result"]["n"] == 20
    assert out["figure_png_b64"]
