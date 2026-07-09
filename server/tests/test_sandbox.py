"""
Tests for sandbox.py's validate_code(). Pure static AST analysis, no
mocks, no API key required, nothing is executed.
"""

import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from sandbox import UnsafeCodeError, validate_code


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
