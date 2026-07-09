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
