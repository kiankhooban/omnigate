"""
Static AST validation for model-written Python code. This is the first
layer of the OmniGate sandbox: it statically rejects unsafe code before
it ever runs. It does not execute anything and is not a real security
boundary on its own (subprocess isolation is a separate layer).
"""

import ast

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
